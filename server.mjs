import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'

const types = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
}

const publicFiles = /^\/(?:index\.html|[a-z-]+\.(?:css|js)|assets\/[a-z.-]+\.(?:svg|json|woff2))$/
const port = Number(process.env.PORT || 4173)

const server = createServer(async (request, response) => {
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end()
    return
  }
  const pathname = request.url?.split('?')[0]
  const path = pathname === '/' ? '/index.html' : pathname
  if (!path || !publicFiles.test(path)) {
    response.writeHead(404).end('Not found')
    return
  }

  const file = new URL('.' + path, import.meta.url)
  try {
    const { size } = await stat(file)
    const type = types[path.split('.').at(-1)]
    response.writeHead(200, {
      'Content-Type': type, 'Content-Length': size, 'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache',
    })
    if (request.method === 'HEAD') response.end()
    else createReadStream(file).on('error', () => response.destroy()).pipe(response)
  } catch {
    response.writeHead(404).end('Not found')
  }
})

server.listen(port, '127.0.0.1', () => {
  console.log(`Meridian is running at http://127.0.0.1:${server.address().port}`)
})
