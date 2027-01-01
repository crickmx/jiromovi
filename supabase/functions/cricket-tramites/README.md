# cricket-tramites — Puente del centro de control de trámites

Edge Function para el espacio privado «Centro de control de trámites MOVI» de
Christofer en Muse. Expone solo los trámites de los grupos activos
Admin/Administración y Desarrollo (`tickets.grupo_asignado_id`): listar, ver
detalle con comentarios y archivos, editar, comentar, resolver y reabrir,
firmando como el Administrador de `CRICKET_ACTOR_EMAIL`.

## Despliegue (una vez)

```bash
supabase secrets set CRICKET_TRAMITES_API_KEY="<clave larga generada por Christofer>"
supabase secrets set CRICKET_ACTOR_EMAIL="ccjimenez@jiro.com.mx"
supabase functions deploy cricket-tramites --no-verify-jwt
```

La misma clave se pega una vez en la pantalla de configuración del espacio en
Muse. No va en el repo, en el chat ni en el código del espacio.

## Uso

`POST /functions/v1/cricket-tramites` con header `x-cricket-key` y JSON
`{ "action": "health" | "catalogos" | "listar" | "detalle" | "editar" |
"comentar" | "resolver" | "reabrir", ... }`. Ver `index.ts` para parámetros.

Rotar la clave: cambiar el secreto y volver a pegarla en el espacio; la
anterior deja de funcionar al instante.
