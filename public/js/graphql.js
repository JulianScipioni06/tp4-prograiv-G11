export async function consultar(operacion, variables = {}) {
  const resp = await fetch('/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ query: operacion, variables }),
  });

  let body;
  try {
    body = await resp.json();
  } catch {
    throw new Error('Respuesta inválida del servidor GraphQL.');
  }

  if (body && Array.isArray(body.errors) && body.errors.length > 0) {
    const err = body.errors[0];
    const mensaje = typeof err?.message === 'string' ? err.message : 'Error de GraphQL.';
    const e = new Error(mensaje);
    if (err?.extensions?.code) e.code = err.extensions.code;
    throw e;
  }

  return body?.data;
}
