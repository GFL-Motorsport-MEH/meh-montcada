// RETIRADA (0199): las pruebas de Business son ahora formularios. Se deja respondiendo «ya no disponible».
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, apikey, authorization, x-client-info', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
Deno.serve((req) => (req.method === 'OPTIONS' ? new Response('ok', { headers: CORS })
  : new Response(JSON.stringify({ error: 'This link is no longer available. Please ask My English House for the new one.' }), { status: 410, headers: { ...CORS, 'Content-Type': 'application/json' } })));
