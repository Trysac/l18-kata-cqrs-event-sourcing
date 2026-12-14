# Kata CQRS + event sourcing — KataJam con un log de eventos como fuente de verdad

[English](README.md)

KataJam (plataforma de game jams: jams, equipos, entregas, votos, resultados) construida con un
**lado de escritura event-sourced** y **proyecciones CQRS** en el lado de lectura. Pasa el contrato
caja negra común de KataJam (46 escenarios Hurl base + escenarios de cambio CS1-CS5, vendorizados
en solo lectura desde `r2-katajam-spec` `spec-v1.0.0` bajo `contract/katajam-spec`) y se mide
contra L13, el mismo producto sobre un único modelo hexagonal + DDD.

- Cada cambio de estado es un evento en un log de solo inserción (`append` con versión esperada,
  `409 concurrent-modification` si choca).
- Deciders puros: `decide(command, state) → events`, `evolve(state, event) → state`. Los mismos
  deciders corren en Node y en el visor de replay estático.
- Seis proyecciones (`jam_view`, `team_view`, `submission_list`, `leaderboard_live`,
  `leaderboard_final`, `audit_timeline`) pliegan el log en orden global; las lecturas son
  eventuales (`X-Consistency: eventual`, `X-Projection-Position`) y `?minPosition=` da
  read-your-writes.
- Viaje en el tiempo: `GET /api/v1/jams/{slug}/leaderboard?asOf=<ISO-8601>` reproduce el log hasta
  un instante.
- Evolución de esquema (upcaster `RatingCast` v1 → v2) y borrado RGPD por crypto-shredding (una
  clave AES-256-GCM por participante; al borrarla los campos personales pasan a `[erased]`).

## Cómo correrlo

Requiere Node.js 24+ (TypeScript nativo) y pnpm 10 (`npx -y pnpm@10.34.9`).

```sh
make setup        # dependencias, Hurl 8.1.0 fijado, hook pre-push
make server       # servidor en modo test en 127.0.0.1:21800 (STORE=pglite|memory)
make conformance  # la suite KataJam en 21800 (+ chequeo en modo prod en 21801)
make ci           # gate local completo: formato, lint, tipos, reglas de dependencias, tests, conformance, seguridad
```

CLI del log de eventos (imprime JSON):

```sh
pnpm kata es:rebuild leaderboard_final --seed   # reconstruye una proyección desde el log semilla
pnpm kata es:replay --to 2000 --seed            # modelo de lectura en una posición global
pnpm kata es:inspect team-<id> --seed           # un stream, decodificado
```

Visor de replay: `make viewer && make viewer-serve` → <http://127.0.0.1:21820/> (estático, 694.877 B,
deslizador de tiempo sobre el leaderboard, corre los mismos deciders en el navegador).

### Puertos

| Puerto | Qué |
|---|---|
| 21800 | Servidor, modo test (`make server`, `make conformance`) |
| 21801 | Servidor, modo prod (chequeo prod-mode de conformance) |
| 21820 | Preview del visor (`make viewer-serve`); puerto por defecto del servidor semilla en proceso del CLI |
| 21832, 21833 | Servidores semilla en proceso del test de volumen y de `scripts/volume.ts` |
| 8080 | Puerto de contrato de la imagen de conformance (fase Docker) |

Todos los puertos locales escuchan en 127.0.0.1 dentro del bloque de protocolo 21800-21899.

## Arquitectura

```
packages/domain       deciders (TS puro, sin Node): Jam, Team, Submission, Ballot, ResultSheet, Participant
packages/eventstore   puerto EventStore, adaptador en memoria, snapshots, suscripción por posición global
packages/projections  seis proyecciones como reducers puros + checkpoints
packages/application  command handlers (cargar → decidir → append), queries, permisos
packages/shared       plataforma técnica reutilizada de L13 (chassis, problems, tokens, tiempo)
adapters/{pg,rest,crypto,notifications}   apps/server   apps/replay-viewer   cli/
```

dependency-cruiser aplica las reglas de dependencias en `make ci`. Detalle:
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Operación: [docs/RUNBOOK.md](docs/RUNBOOK.md).
Decisiones: [docs/adr/](docs/adr/) (20 ADR). Escenarios de cambio:
[docs/CHANGE-SCENARIOS.md](docs/CHANGE-SCENARIOS.md).

## Mediciones

De `metrics/kata-metrics.json` (kata-metrics.v1) y `evidence/volume/volume.json`, medido en el PC
de desarrollo local (Intel Core Ultra 7 258V, 8 vCPU, 32 GB, Windows 11, Node 26).

| Métrica | Valor |
|---|---|
| Conformance | 59/59 archivos Hurl (46 base + CS1-CS5) + prod-mode; 476 eventos verificados, 0 inválidos, 14/14 tipos de evento |
| Cobertura de líneas | 94,35 % (domain/eventstore/projections ≥ 90 % obligatorio) |
| Mutation score, deciders (domain) | 92,32 % (StrykerJS, umbral 85 %) |
| Tamaño del código | 5.499 líneas no vacías en 42 archivos (sin tests); 5.157 sin líneas solo de comentario |
| Rebuild de la semilla (4.089 eventos) | 12 ms para `leaderboard_live` (`pnpm kata es:rebuild leaderboard_live --seed`, una ejecución; objetivo < 5 s) |
| Rebuild de 1 M de eventos (1.001.805 eventos, 882.000 streams, memoria) | 3,34 s, ≈ 300.000 eventos/s |
| Replay de arranque del lado de escritura con 1 M de eventos | 10,3 s (runtime en memoria; el objetivo de 5 s aplica al almacén durable, ADR-0020) |
| Heap tras el arranque con 1 M de eventos | 2,26 GB |
| Cargar un stream de 10.000 eventos | 68,8 ms con fold completo, 0,6 ms desde un snapshot |

Sin medir todavía (fase Docker, listado en `pending`): carga judging-rush, p50/p95/p99, RSS, cold
start, imagen de contenedor, ZAP.

### Hallazgos del test de volumen

- **Los command handlers no usan snapshots.** El event store implementa
  `saveSnapshot`/`loadSnapshot` y su efecto se mide arriba, pero los handlers leen el estado del
  índice de escritura en memoria (ADR-0009), que ya contiene todos los agregados. ADR-0020 acota
  ADR-0005: los snapshots son una capacidad del almacén hasta que el almacén durable los use al
  arrancar.
- **El replay de arranque supera el antiguo umbral de ADR-0015.** Con 1 M de eventos el lado de
  escritura tarda 10,3 s en reconstruir su índice y el modelo de lectura (disparador de 5 s), con
  2,26 GB de heap. El runtime en memoria arranca vacío tras un reinicio, así que ADR-0020 lleva el
  objetivo de 5 s al almacén durable: arranque desde un snapshot persistido más la cola, medido en
  la corrida de volumen de la fase Docker (D4).

## Comparación con L13

Mismo contrato, misma semilla, misma suite. L13 es un único modelo hexagonal + DDD con almacén
relacional; L18 guarda un log de eventos y deriva todas las lecturas.

| | L13 hexagonal + DDD | L18 CQRS + ES |
|---|---|---|
| Conformance | 59/59 + prod-mode | 59/59 + prod-mode |
| Líneas de código / archivos (no vacías, sin líneas solo de comentario) | 5.862 / 36 | 5.157 / 42 |
| Cobertura de líneas | 93,65 % | 94,35 % |
| Mutation score (núcleo) | 93,44 % | 92,32 % |
| Lecturas | fuertes | eventuales, `?minPosition=` para read-your-writes |
| Historia y auditoría | tabla de auditoría | el propio log; viaje en el tiempo `asOf`; inspección de streams |
| Borrado (CS5) | borrar / anonimizar filas | crypto-shredding: el log sigue inmutable |
| Cambio de esquema (CS1) | migración | upcaster; el corpus v1 congelado sigue cargando |

Los dos totales de tamaño cuentan conjuntos de unidades distintos (L13 incluye una composición de
navegador de 1.293 líneas; L18 incluye el visor de replay de 227 líneas y el CLI de 286).

Los escenarios de cambio no se comparan uno a uno: L13 construyó cada escenario después de la base,
mientras que L18 construyó todos con la base contra el contrato completo y cada rama `change/csN`
solo activa uno (ADR-0019, revisable por Miguel). Los diffs de rama de L18 (CS1 4 archivos / +103,
CS2-CS5 2 archivos / +5 cada uno) miden activar un comportamiento ya construido; los de L13 (6-9
archivos, +38 a +352) miden construirlo. `docs/CHANGE-SCENARIOS.md` da además una estimación del
tamaño pre-integrado.

## Cuándo NO usar event sourcing

- **El negocio no hace preguntas sobre el pasado.** Si nadie necesita "cómo estaba el leaderboard a
  las 18:00" ni una auditoría completa, el log es coste sin retorno; un modelo relacional (L13) es
  más simple.
- **Lectura fuerte tras escritura en todas partes.** Las proyecciones eventuales exigen fontanería
  tipo `minPosition` o una espera en cada flujo de cliente que lee lo que acaba de escribir.
- **Casi todo CRUD con pocas reglas.** Deciders, eventos, proyecciones y upcasters son cuatro
  artefactos donde bastaría una tabla y un formulario.
- **Datos personales que hay que borrar de verdad.** Un log inmutable obliga a crypto-shredding y a
  gestionar claves; borrar una fila es mucho más fácil de explicar a un auditor.
- **Logs grandes sin plan para el arranque.** Esta kata reconstruye todo en memoria al arrancar; con
  1 M de eventos son 10 s y 2,3 GB. Producción necesita proyecciones persistentes y snapshots en el
  camino de carga desde el primer día.
- **Un equipo nuevo en el patrón con fecha límite.** Versionar eventos, reproducir proyecciones y
  depurar lecturas eventuales son habilidades; los primeros errores quedan en el log para siempre.

## Kafka y Redis (E8, ADR-0021)

Opcional con `KATA_KAFKA_BROKERS` y `KATA_REDIS_URL`: cada CloudEvent publicado va también a un
tópico de Redpanda (`katajam.events`, una partición, clave = subject); un consumidor lo pliega en
un leaderboard de Redis (idempotente, dedupe por `seq`); el cursor del despachador vive en Redis,
así un reinicio retoma en vez de saltar eventos. Las lecturas REST siguen en el modelo de lectura
en proceso (ADR-0015). Verificar con contenedores reales (imágenes fijadas, se destruyen al
terminar): `make e8-integration`. El test comprueba que el leaderboard de Redis coincide con
`leaderboardLive` en cada jam del seed.

## Fase Docker

El runtime PostgreSQL 17, Mailpit, Jaeger, la carga judging-rush y la corrida de 1 M de eventos
sobre Postgres necesitan Docker: `odd/tasks/docker-phase.md`.

## Más

- `SPEC.md` — alcance y objetivos · `STATE.md` — estado actual · `CHANGELOG.md` — versiones
- `docs/development-report.md` — generado desde `devlog/` (`make report`)
- `katajam.impl.yaml` — manifiesto de implementación (r2-impl.v1)
