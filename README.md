# Dev Coffee API

API RESTful para gerenciar a fila de pedidos da cafeteria Dev Coffee, construída **somente com módulos nativos do Node.js** (`node:http`), sem Express e sem nenhuma dependência externa. Os dados ficam em memória: reiniciar o servidor zera a fila.

**Autor:** Guilherme Hartmann — ULBRA, Desenvolvimento Back-End (AP2)

## Como executar

Requisito: Node.js 18 ou superior. Não há `npm install` a fazer, pois o projeto não tem dependências.

```bash
npm start
```

O servidor sobe em `http://localhost:3000`. Para usar outra porta: `PORT=4000 npm start`.

## Modelo do recurso

```json
{ "id": 1, "client": "Nome do Cliente", "item": "Nome do Café/Produto", "status": "pendente" }
```

`status` aceita apenas `"pendente"`, `"pronto"` ou `"cancelado"`.

## Endpoints

| Método | Rota | Sucesso | Erros | Descrição |
|--------|------|---------|-------|-----------|
| GET | `/orders` | 200 | — | Lista todos os pedidos. Filtro opcional `?status=` |
| GET | `/orders/:id` | 200 | 404 | Busca um pedido |
| POST | `/orders` | 201 | 400 | Cria pedido com `client` e `item` |
| PATCH | `/orders/:id/status` | 200 | 400, 404 | Atualiza somente o status |
| DELETE | `/orders/:id` | 204 | 404 | Remove o pedido (corpo vazio) |
| qualquer | `/*` | — | 404 | Rota ou verbo não previsto, com JSON de erro |

Todas as respostas com corpo usam `Content-Type: application/json; charset=utf-8`. As de erro seguem o formato `{ "error": "mensagem" }`.

## Exemplos (cURL)

### POST /orders

```bash
curl -i -X POST http://localhost:3000/orders \
  -H "Content-Type: application/json" \
  -d '{"client":"Maria","item":"Cappuccino"}'
```

```
HTTP/1.1 201 Created
Content-Type: application/json; charset=utf-8
Location: /orders/1

{"id":1,"client":"Maria","item":"Cappuccino","status":"pendente"}
```

O `id` é gerado pelo servidor e o status inicial é sempre `"pendente"`; `id` ou `status` enviados no corpo são ignorados.

Campo faltando ou tipo errado → `400`:

```bash
curl -i -X POST http://localhost:3000/orders -H "Content-Type: application/json" -d '{"client":"Maria"}'
```

```json
{"error":"Campos obrigatórios: \"client\" e \"item\" (textos não vazios)."}
```

JSON malformado, corpo vazio ou corpo que não é objeto → `400`:

```json
{"error":"Corpo inválido: JSON malformado."}
```

### GET /orders

```bash
curl -i http://localhost:3000/orders
```

```json
[{"id":1,"client":"Maria","item":"Cappuccino","status":"pendente"},{"id":2,"client":"João","item":"Café com leite","status":"pendente"}]
```

Filtro por status:

```bash
curl -i "http://localhost:3000/orders?status=pendente"
```

Um valor de filtro sem pedidos correspondentes retorna `200` com `[]`.

### GET /orders/:id

```bash
curl -i http://localhost:3000/orders/1
```

```json
{"id":1,"client":"Maria","item":"Cappuccino","status":"pendente"}
```

Inexistente (ou id não numérico) → `404`:

```json
{"error":"Pedido não encontrado."}
```

### PATCH /orders/:id/status

```bash
curl -i -X PATCH http://localhost:3000/orders/1/status \
  -H "Content-Type: application/json" \
  -d '{"status":"pronto"}'
```

```json
{"id":1,"client":"Maria","item":"Cappuccino","status":"pronto"}
```

Status inválido → `400`:

```bash
curl -i -X PATCH http://localhost:3000/orders/1/status -H "Content-Type: application/json" -d '{"status":"entregue"}'
```

```json
{"error":"Status inválido. Valores aceitos: pendente, pronto, cancelado."}
```

Pedido inexistente → `404` `{"error":"Pedido não encontrado."}`

### DELETE /orders/:id

```bash
curl -i -X DELETE http://localhost:3000/orders/1
```

```
HTTP/1.1 204 No Content
```

Sem corpo e sem `Content-Type`. Pedido inexistente → `404`.

### Rota ou verbo não previsto

```bash
curl -i -X PUT http://localhost:3000/orders/1
```

```json
{"error":"Rota não encontrada: PUT /orders/1"}
```

## Decisões técnicas

- **Leitura do body por streams:** `readBody()` consome `req.on('data')` e `req.on('end')`. Os chunks são acumulados como `Buffer` e convertidos para texto só no final, para não corromper caracteres multibyte (como "é") divididos entre chunks.
- **Tolerância a falhas:** `JSON.parse` fica em `try/catch` em `parseJsonObject()`, e o handler principal tem um `try/catch` global que responde `500` para erros inesperados. Entrada malformada nunca derruba o servidor.
- **Limite de corpo:** corpos acima de 1 MB recebem `413`.
- **Roteamento manual:** a URL é interpretada com a classe `URL` nativa e o caminho é dividido em segmentos.
- **Zero dependências:** o `package.json` tem apenas o script `start` e nenhum bloco `dependencies`.
