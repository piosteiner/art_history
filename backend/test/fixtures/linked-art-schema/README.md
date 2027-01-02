# Linked Art schemas (test fixtures)

Copies of the Linked Art API 1.0 JSON schemas and the JSON-LD context, used by `test/e2e/linked-art.spec.js` to check
the documents of `/v1/linked-art/…` (`src/linked-art.js`) — copied unchanged on 2027-01-02 from:

- `https://linked.art/api/1.0/schema/<name>.json` — core, object, set, person, group, place, concept, event, text;
  `visual.json` is `image.json` there (the Visual Content schema, endpoint `visual`)
- `context.json` = `https://linked.art/ns/v1/linked-art.json`

The schemas still write tuples as `items: [...]` (draft 4); the test turns them into `prefixItems` when it loads them
instead of changing the files. To update: download them again and run the test.
