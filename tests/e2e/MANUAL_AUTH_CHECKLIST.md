# Checklist manual — inicio de sesión de atletas (producción)

Google (único proveedor social activo, ver `VITE_CLERK_OAUTH_PROVIDERS`) no se puede automatizar contra producción (Clerk de producción + cuentas reales).
Correr esta lista después de cada deploy que toque auth (`client/pages/auth/*`, `client/lib/api.ts`,
`/api/auth/*`, configuración de Clerk). Usar cuentas personales de prueba, nunca de atletas reales.
Lo demás (código por correo, returnTo, sesión expirada, Clerk bloqueado, 404 HTML, error boundary)
ya lo cubre `tests/e2e/athlete-auth.ui.e2e.ts` / `athlete-auth.clerk.e2e.ts`.

Dispositivos: iPhone (Safari), Android (Chrome), escritorio (Chrome y Safari). Marcar cada casilla por dispositivo.

## 1. Google
- [ ] `/login` → "Google" → selector de cuenta de Google → vuelve a `/sso-callback` → termina en `/portal` en menos de ~5 s.
- [ ] Cuenta de Google nueva (nunca usada en Triboo): crea el atleta y pide completar perfil (`/portal/complete-profile`) si falta fecha de nacimiento / género.
- [ ] Cuenta de Google cuyo correo ya existía como atleta por código: entra a la MISMA cuenta (mismas inscripciones), no crea un duplicado.
- [ ] Desde un evento: "Inscribirme" sin sesión → Google → regresa al mismo evento (`returnTo`), no al portal.
- [ ] Cancelar en la pantalla de Google (cerrar / "Atrás") → regresa a `/login` sin pantalla en blanco ni bucle.

## 2. Errores visibles (en español)
- [ ] Cuenta social sin correo verificado → "No pudimos obtener un correo verificado de esa cuenta. Entra con el código por correo." + "Volver a iniciar sesión" lleva a `/login` y NO vuelve a intentar solo.
- [ ] Con bloqueador de anuncios / Brave estricto: `/login` sigue funcionando con el código por correo; `/sso-callback` muestra "No pudimos cargar el inicio de sesión seguro…" (máx. ~25 s), nunca spinner infinito.
- [ ] Desde Instagram / WhatsApp (abrir el link dentro de la app): en lugar de los botones de Google aparece el aviso "El acceso con Google no funciona dentro de esta app"; el código por correo funciona ahí mismo; "Copiar enlace" copia la URL.

## 3. Sesión
- [ ] "Cerrar sesión" (escritorio: barra lateral; móvil: menú ☰) → `/login`; recargar `/portal` pide iniciar sesión otra vez y NO entra solo con Google.
- [ ] Dejar el portal abierto con la sesión vencida (o cerrar sesión en otra pestaña) y navegar: aparece "Tu sesión expiró"; "Iniciar sesión de nuevo" regresa a la misma página tras entrar. Con sesión de Google viva, debe restaurarse solo ("Sesión restaurada").
- [ ] Iniciar con Google en dos pestañas a la vez: ambas quedan dentro, sin errores.

## 4. Configuración (una vez por release)
- [ ] Clerk de producción: Paths → Sign-in URL = `https://<dominio>/login`, redirect/callback = `/sso-callback`; dominios autorizados incluyen el dominio principal y los subdominios de eventos.
- [ ] Google Cloud: redirect URIs de Clerk de producción vigentes.
- [ ] Vercel: `VITE_CLERK_PUBLISHABLE_KEY` empieza con `pk_live_` y `CLERK_SECRET_KEY` con `sk_live_` (nunca llaves `test` en producción, ni llaves `live` en `.env` local).

Anotar fecha, dispositivo, versión desplegada y cualquier fallo (captura + hora) en el ticket del release.
