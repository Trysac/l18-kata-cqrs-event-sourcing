# KataJam spec — un dominio, cinco arquitecturas, medidas

> **Tesis:** no es "la arquitectura X es mejor". Es **lo que cuesta cada arquitectura en este
> dominio, con estas cifras**: el mismo contrato, los mismos 46 escenarios de caja negra y los
> mismos cinco cambios de negocio, aplicados a un monolito en capas de control, hexagonal + DDD,
> CQRS + event sourcing, microservicios orientados a eventos y dos frontends.

[English](README.md) · Licencia: MIT · Spec v1.0.0 · Validación local: `make ci`

KataJam es una plataforma para organizar **game jams**: fases con plazos, tema oculto, equipos,
entregas versionadas con declaración de uso de IA, calificaciones ponderadas con conflictos de
interés y un ranking bayesiano que se publica una vez y no cambia nunca.

Este repositorio es el **contrato común** de la familia R2. No contiene ninguna kata: contiene
aquello contra lo que todas se construyen y se miden.

## Contenido

| Artefacto | Ruta |
|---|---|
| Reglas del dominio e invariantes I1-I10 | [`docs/spec/domain.md`](docs/spec/domain.md) |
| Contrato REST (OpenAPI 3.1) y catálogo de errores RFC 9457 | [`openapi/`](openapi/) |
| Eventos (AsyncAPI 3.0 sobre CloudEvents 1.0) | [`asyncapi/`](asyncapi/) |
| SDL GraphQL y JSON Schemas 2020-12 | [`graphql/`](graphql/), [`schemas/`](schemas/) |
| Suite de aceptación: 46 escenarios Hurl | [`conformance/hurl/`](conformance/hurl/) |
| Escenarios de cambio CS1-CS5 | [`change-scenarios/`](change-scenarios/) |
| Semilla determinista (semilla 2027) | [`seed/`](seed/) |
| Perfil de carga `judging-rush` (k6) | [`load/`](load/) |
| Esquemas `kata-metrics.v1` y `r2-impl.v1` | [`metrics/`](metrics/), [`impl/`](impl/) |
| Sitio y panel comparativo | [`site/`](site/) |
| Oráculo de referencia (fixture de pruebas) | [`reference/`](reference/) |

## Cifras clave (medidas)

- 46 escenarios base y 13 de escenarios de cambio, todos en verde contra el oráculo.
- La suite detecta **12 de 12** fallos sembrados (puntuación de mutación de la suite: 100 %).
- Semilla de 3.655 registros cargada por API en unos 4 s con huella exacta.
- `make ci` completo en menos de 2 minutos, sin Docker.

## Probar en 60 segundos

```bash
make setup
make conformance
make seed-check
make site && make site-serve   # http://127.0.0.1:29210
```

Contra **tu kata** en modo test: `make conformance-target BASE_URL=http://127.0.0.1:8080`.
Guía para quien construye una kata: [`docs/implementing-a-kata.md`](docs/implementing-a-kata.md).

## Cuándo NO usar esta spec

Para comparar lenguajes (eso es R1), para declarar un ganador universal o como producto real de
game jams (la autenticación es de demostración).

## Limitaciones

Las cifras valen para este dominio, este volumen y este runner compartido; la varianza se publica
junto a la mediana. Las corridas de carga completas y la imagen de contenedor quedan para los
trabajos de comparación de cada kata ([`odd/tasks/docker-phase.md`](odd/tasks/docker-phase.md)).
