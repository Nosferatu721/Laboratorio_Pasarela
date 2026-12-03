import type { APIGatewayProxyResultV2 } from 'aws-lambda';
import { construirOpenApi } from '../docs/openapi';
import { json } from '../lib/http';

/*
 * Documentación de la API. No pasa por config(): debe abrir aunque falten las
 * variables de la BD o de DEUNA, y no se guarda en la bitácora.
 */

/** Swagger UI fijado a una versión, con SRI para que el CDN no pueda cambiar el código. */
const SWAGGER_UI = {
  version: '5.36.0',
  css: 'sha384-z/AtSaOHGn5MJ5auAHXUypohywlIWLBZo1jeGmhdpVIbCnFhxAH92cwdV41oyINc',
  js: 'sha384-fUpRgC19yPykTqzdrUbdAg8NTiu16NEKf9U12J+IJWCg8/1mEI8f2+PEIz60Wyd+',
};
const CDN = `https://cdn.jsdelivr.net/npm/swagger-ui-dist@${SWAGGER_UI.version}`;

const HTML = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Pasarela DEUNA · API</title>
  <link rel="stylesheet" href="${CDN}/swagger-ui.css" integrity="${SWAGGER_UI.css}" crossorigin="anonymous">
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="${CDN}/swagger-ui-bundle.js" integrity="${SWAGGER_UI.js}" crossorigin="anonymous"></script>
  <script>
    // Relativo a /docs: funciona en local y desplegado.
    window.ui = SwaggerUIBundle({ url: 'openapi.json', dom_id: '#swagger-ui', deepLinking: true, tryItOutEnabled: true });
  </script>
</body>
</html>`;

/** GET /openapi.json */
export async function spec(): Promise<APIGatewayProxyResultV2> {
  return json(200, construirOpenApi(process.env.WEBHOOK_HEADER || 'x-celya-webhook'));
}

/** GET /docs */
export async function ui(): Promise<APIGatewayProxyResultV2> {
  return { statusCode: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }, body: HTML };
}
