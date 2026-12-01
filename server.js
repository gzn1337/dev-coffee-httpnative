'use strict';

/**
 * Dev Coffee API
 * Gerencia a fila de pedidos da cafeteria usando APENAS módulos nativos do Node.js.
 * Dados mantidos em memória (reiniciar o servidor zera a fila).
 */

const http = require('node:http');

// ---------------------------------------------------------------------------
// Configuração e estado em memória
// ---------------------------------------------------------------------------

const PORT = process.env.PORT || 3000;
const VALID_STATUS = ['pendente', 'pronto', 'cancelado'];
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB: proteção contra corpos gigantes

const orders = [];
let nextId = 1; // ID sequencial automático

// ---------------------------------------------------------------------------
// Utilitários de resposta
// ---------------------------------------------------------------------------

/** Erro com status HTTP associado, usado para abortar o fluxo de um handler. */
class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

/** Envia JSON com o Content-Type explícito exigido pela especificação. */
function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

/** 204 No Content: sem corpo e sem Content-Type. */
function sendNoContent(res) {
  res.writeHead(204);
  res.end();
}

function sendError(res, statusCode, message) {
  sendJson(res, statusCode, { error: message });
}

// ---------------------------------------------------------------------------
// Leitura e parsing do corpo (streams)
// ---------------------------------------------------------------------------

/**
 * Lê o corpo da requisição consumindo os eventos 'data' e 'end' do stream.
 * Os chunks são acumulados como Buffer e só convertidos para string no final,
 * evitando corromper caracteres multibyte (ex.: "café") divididos entre chunks.
 */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true; // continua drenando o stream, mas descarta os dados
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (tooLarge) {
        return reject(new HttpError(413, 'Corpo da requisição excede o limite de 1 MB.'));
      }
      resolve(Buffer.concat(chunks).toString('utf8'));
    });

    req.on('error', reject);
  });
}

/**
 * Converte o texto em objeto JSON. JSON.parse fica dentro de try/catch para que
 * entradas malformadas nunca derrubem o processo.
 */
function parseJsonObject(raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    throw new HttpError(400, 'Corpo inválido: JSON malformado.');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new HttpError(400, 'Corpo inválido: esperado um objeto JSON.');
  }
  return data;
}

// ---------------------------------------------------------------------------
// Validações
// ---------------------------------------------------------------------------

const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== '';

const isValidStatus = (value) => VALID_STATUS.includes(value);

/** Converte o segmento da URL em ID numérico; retorna null se não for inteiro positivo. */
function parseId(segment) {
  return /^\d+$/.test(segment) ? Number(segment) : null;
}

function findOrder(id) {
  return id === null ? undefined : orders.find((order) => order.id === id);
}

// ---------------------------------------------------------------------------
// Handlers das rotas
// ---------------------------------------------------------------------------

/** GET /orders[?status=...] */
function listOrders(res, searchParams) {
  const status = searchParams.get('status');
  const result = status === null ? orders : orders.filter((order) => order.status === status);
  sendJson(res, 200, result);
}

/** GET /orders/:id */
function getOrder(res, idSegment) {
  const order = findOrder(parseId(idSegment));
  if (!order) return sendError(res, 404, 'Pedido não encontrado.');
  return sendJson(res, 200, order);
}

/** POST /orders  { "client": "...", "item": "..." } */
async function createOrder(req, res) {
  const body = parseJsonObject(await readBody(req));

  if (!isNonEmptyString(body.client) || !isNonEmptyString(body.item)) {
    throw new HttpError(400, 'Campos obrigatórios: "client" e "item" (textos não vazios).');
  }

  // id e status vêm sempre do servidor, mesmo que o cliente envie algo parecido.
  const order = {
    id: nextId++,
    client: body.client.trim(),
    item: body.item.trim(),
    status: 'pendente',
  };
  orders.push(order);

  sendJson(res, 201, order, { Location: `/orders/${order.id}` });
}

/** PATCH /orders/:id/status  { "status": "pronto" } */
async function updateOrderStatus(req, res, idSegment) {
  // O corpo é sempre consumido antes de responder, mesmo quando o pedido não existe.
  const raw = await readBody(req);

  const order = findOrder(parseId(idSegment));
  if (!order) throw new HttpError(404, 'Pedido não encontrado.');

  const body = parseJsonObject(raw);
  if (!isValidStatus(body.status)) {
    throw new HttpError(400, `Status inválido. Valores aceitos: ${VALID_STATUS.join(', ')}.`);
  }

  order.status = body.status; // atualiza somente o status
  sendJson(res, 200, order);
}

/** DELETE /orders/:id */
function deleteOrder(res, idSegment) {
  const id = parseId(idSegment);
  const index = id === null ? -1 : orders.findIndex((order) => order.id === id);
  if (index === -1) return sendError(res, 404, 'Pedido não encontrado.');

  orders.splice(index, 1);
  return sendNoContent(res);
}

// ---------------------------------------------------------------------------
// Roteador
// ---------------------------------------------------------------------------

async function route(req, res) {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch (err) {
    throw new HttpError(400, 'URL inválida.');
  }

  const method = req.method;
  const segments = url.pathname.split('/').filter(Boolean); // '/orders/1' -> ['orders', '1']

  if (segments[0] === 'orders') {
    // /orders
    if (segments.length === 1) {
      if (method === 'GET') return listOrders(res, url.searchParams);
      if (method === 'POST') return createOrder(req, res);
    }

    // /orders/:id
    if (segments.length === 2) {
      if (method === 'GET') return getOrder(res, segments[1]);
      if (method === 'DELETE') return deleteOrder(res, segments[1]);
    }

    // /orders/:id/status
    if (segments.length === 3 && segments[2] === 'status' && method === 'PATCH') {
      return updateOrderStatus(req, res, segments[1]);
    }
  }

  // Qualquer rota ou verbo não previsto
  return sendError(res, 404, `Rota não encontrada: ${method} ${url.pathname}`);
}

// ---------------------------------------------------------------------------
// Servidor
// ---------------------------------------------------------------------------

const server = http.createServer(async (req, res) => {
  try {
    await route(req, res);
  } catch (err) {
    if (res.headersSent) return;
    if (err instanceof HttpError) return sendError(res, err.statusCode, err.message);
    console.error(err);
    return sendError(res, 500, 'Erro interno do servidor.');
  }
});

server.listen(PORT, () => {
  console.log(`Dev Coffee API rodando em http://localhost:${PORT}`);
});
