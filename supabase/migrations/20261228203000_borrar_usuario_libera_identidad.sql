-- TKA0D81: eliminar un usuario no liberaba su correo.
-- safe_delete_user cambiaba auth.users.email pero no auth.identities.

CREATE OR REPLACE FUNCTION public.safe_delete_user(user_id_to_delete uuid, deleted_by_admin_id uuid, deletion_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
target_user RECORD;
admin_user RECORD;
active_admin_count integer;
deleted_email text;
result jsonb;
BEGIN
-- Get target user info
SELECT * INTO target_user
FROM usuarios
WHERE id = user_id_to_delete;

-- Verify user exists
IF NOT FOUND THEN
RETURN jsonb_build_object(
'success', false,
'error', 'Usuario no encontrado',
'error_code', 'USER_NOT_FOUND'
);
END IF;

-- Verify user is not already deleted
IF target_user.is_deleted = true THEN
RETURN jsonb_build_object(
'success', false,
'error', 'Usuario ya está eliminado',
'error_code', 'USER_ALREADY_DELETED'
);
END IF;

-- Verify admin exists and is active
SELECT * INTO admin_user
FROM usuarios
WHERE id = deleted_by_admin_id;

IF NOT FOUND OR admin_user.rol != 'Administrador' OR admin_user.is_deleted = true THEN
RETURN jsonb_build_object(
'success', false,
'error', 'Administrador inválido o no autorizado',
'error_code', 'INVALID_ADMIN'
);
END IF;

-- Prevent self-deletion
IF user_id_to_delete = deleted_by_admin_id THEN
RETURN jsonb_build_object(
'success', false,
'error', 'No puedes eliminarte a ti mismo',
'error_code', 'CANNOT_DELETE_SELF'
);
END IF;

-- If deleting an admin, check if it's the last active admin
IF target_user.rol = 'Administrador' THEN
SELECT COUNT(*) INTO active_admin_count
FROM usuarios
WHERE rol = 'Administrador'
AND is_deleted = false
AND activo = true
AND id != user_id_to_delete;

IF active_admin_count = 0 THEN
RETURN jsonb_build_object(
'success', false,
'error', 'No se puede eliminar el último administrador activo',
'error_code', 'LAST_ADMIN'
);
END IF;
END IF;

-- ✅ NUEVO: Generar email dummy único para liberar el email_laboral
deleted_email := 'deleted-' || LEFT(user_id_to_delete::text, 8) || '@deleted.local';

-- ✅ NUEVO: Modificar email en auth.users para liberar el email_laboral
BEGIN
UPDATE auth.users
SET 
email = deleted_email,
email_confirmed_at = NULL,
updated_at = now()
WHERE id = user_id_to_delete;

-- GoTrue busca correos duplicados en auth.identities antes que en auth.users:
-- si la identidad conserva el correo, el alta nueva contesta «already registered».
-- (identities.email se genera desde identity_data.)
DELETE FROM auth.identities WHERE user_id = user_id_to_delete AND provider <> 'email';
UPDATE auth.identities
SET identity_data = jsonb_set(identity_data, '{email}', to_jsonb(deleted_email)), updated_at = now()
WHERE user_id = user_id_to_delete;

RAISE LOG '[safe_delete] Email liberado: % -> %', target_user.email_laboral, deleted_email;
EXCEPTION WHEN OTHERS THEN
RAISE WARNING '[safe_delete] Error al modificar auth.email: %', SQLERRM;
-- Continuar con soft delete aunque falle auth.users
END;

-- Perform soft delete en tabla usuarios
UPDATE usuarios
SET 
is_deleted = true,
deleted_at = now(),
deleted_by_user_id = deleted_by_admin_id,
estado = 'eliminado',
activo = false
WHERE id = user_id_to_delete;

-- Create audit log entry
INSERT INTO audit_logs (
action,
performed_by,
target_user_id,
target_resource_type,
target_resource_id,
details
) VALUES (
'USER_DELETE',
deleted_by_admin_id,
user_id_to_delete,
'usuario',
user_id_to_delete,
jsonb_build_object(
'user_name', target_user.nombre,
'user_rol', target_user.rol,
'user_email_laboral', target_user.email_laboral,
'auth_email_replaced', deleted_email,
'deletion_reason', deletion_reason,
'deletion_type', 'soft_delete_with_email_release'
)
);

-- Build success response
result := jsonb_build_object(
'success', true,
'message', 'Usuario eliminado correctamente. Email liberado para reutilización.',
'deletion_type', 'soft_delete',
'email_released', true,
'user', jsonb_build_object(
'id', target_user.id,
'nombre', target_user.nombre,
'rol', target_user.rol,
'email_laboral_original', target_user.email_laboral
),
'deleted_at', now(),
'deleted_by', jsonb_build_object(
'id', admin_user.id,
'nombre', admin_user.nombre
)
);

RETURN result;

EXCEPTION
WHEN OTHERS THEN
RETURN jsonb_build_object(
'success', false,
'error', 'Error inesperado durante la eliminación',
'error_code', 'UNEXPECTED_ERROR',
'sqlstate', SQLSTATE,
'message', SQLERRM
);
END;
$function$;

-- Usuarios ya eliminados antes de este cambio. Idempotente.
DELETE FROM auth.identities i
USING public.usuarios u
WHERE i.user_id = u.id AND u.is_deleted AND i.provider <> 'email';

UPDATE auth.identities i
SET identity_data = jsonb_set(i.identity_data, '{email}', to_jsonb(a.email::text)), updated_at = now()
FROM public.usuarios u
JOIN auth.users a ON a.id = u.id
WHERE i.user_id = u.id
  AND u.is_deleted
  AND a.email LIKE 'deleted-%@deleted.local'
  AND i.identity_data->>'email' IS DISTINCT FROM a.email::text;

-- Estas funciones no comprueban quién llama: cualquier sesión podía eliminar
-- usuarios pasando el id de un administrador. Solo las usa la edge function
-- delete-user (service_role), que sí valida al administrador.
REVOKE EXECUTE ON FUNCTION public.safe_delete_user(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.repair_deleted_users_emails() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.safe_delete_user(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.repair_deleted_users_emails() TO service_role;
