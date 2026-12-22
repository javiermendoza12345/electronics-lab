import type { HttpReply, HttpRequest } from './http.js';

const json = (value: unknown, status = 200): HttpReply => ({ status, type: 'application/json', body: JSON.stringify(value) });

const HOME = `<!DOCTYPE html>
<html><head><title>API del laboratorio</title></head><body>
<h1>API del laboratorio</h1>
<p>Servidor web de la red simulada, para probar peticiones desde tu placa.</p>
<ul>
<li><a href="/hora">/hora</a>: fecha y hora</li>
<li><a href="/clima?ciudad=Madrid">/clima?ciudad=Madrid</a>: tiempo inventado de una ciudad</li>
<li><a href="/eco">/eco</a>: devuelve la petición tal como llegó</li>
</ul>
</body></html>`;

const SKIES = ['despejado', 'nublado', 'lluvia', 'viento'] as const;

/** Tiempo inventado, siempre el mismo para la misma ciudad. */
function weather(city: string): HttpReply {
  let seed = 7;
  for (const c of city.toLowerCase()) seed = (seed * 31 + (c.codePointAt(0) ?? 0)) % 9973;
  return json({ ciudad: city, temperatura: 8 + (seed % 25), humedad: 30 + (seed % 60), cielo: SKIES[seed % SKIES.length] });
}

function time(now: Date): HttpReply {
  const two = (n: number): string => String(n).padStart(2, '0');
  return json({
    fecha: `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`,
    hora: `${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`,
    unix: Math.floor(now.getTime() / 1000),
  });
}

/** `http://api.lab`: servidor web de la red simulada con datos de prueba. */
export function labApi(request: HttpRequest, now: Date): HttpReply {
  switch (request.path) {
    case '/':
      return { status: 200, type: 'text/html; charset=utf-8', body: HOME };
    case '/hora':
      return time(now);
    case '/clima':
      return weather(request.query.get('ciudad') ?? 'Madrid');
    case '/eco':
      return json({ metodo: request.method, ruta: request.path, consulta: Object.fromEntries(request.query), cabeceras: request.headers, cuerpo: request.body });
    default:
      return json({ error: 'No existe', ruta: request.path }, 404);
  }
}
