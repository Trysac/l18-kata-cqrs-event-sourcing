// `make validate-manifest`: validates portfolio.yaml against the Portfolio Hub schema
// (HUB_DIR, default ../portfolio-hub). Read-only on the hub checkout.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";
import { parse } from "yaml";
import { repoRoot } from "./lib/tools.ts";

type AddFormats = (ajv: Ajv2020) => Ajv2020;
const addFormats = ((addFormatsModule as unknown as { default?: AddFormats }).default ??
  addFormatsModule) as unknown as AddFormats;

const hub = resolve(repoRoot, process.env.HUB_DIR ?? "../portfolio-hub", "schema");
if (!existsSync(join(hub, "portfolio.schema.json"))) {
  console.error(
    `portfolio-hub schema not found in ${hub}: set HUB_DIR to a portfolio-hub checkout`,
  );
  process.exit(2);
}
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
for (const f of ["mesh.schema.json", "evidence.schema.json"]) {
  ajv.addSchema(JSON.parse(readFileSync(join(hub, f), "utf8")) as object);
}
const validate = ajv.compile(
  JSON.parse(readFileSync(join(hub, "portfolio.schema.json"), "utf8")) as object,
);
const doc = parse(readFileSync(join(repoRoot, "portfolio.yaml"), "utf8"));
if (validate(doc)) {
  console.log("portfolio.yaml is valid against the portfolio-hub schema");
} else {
  for (const e of validate.errors ?? []) console.error(`${e.instancePath || "/"} ${e.message}`);
  process.exit(1);
}
