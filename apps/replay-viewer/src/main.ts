// Replay viewer DOM layer (ADR-0018): a jam select, a time slider and the leaderboard table. All
// logic lives in replay.ts; this file only renders what the use cases return.
import seed from "../../../contract/katajam-spec/seed/snapshot/katajam-seed-v1.ndjson?raw";
import { replaySeed } from "./replay.ts";

const STEP_HOURS = 6;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function instants(from: string, to: string): string[] {
  const end = Temporal.Instant.from(to);
  const out: string[] = [];
  for (
    let t = Temporal.Instant.from(from);
    Temporal.Instant.compare(t, end) < 0;
    t = t.add({ hours: STEP_HOURS })
  )
    out.push(t.toString());
  out.push(end.toString());
  return out;
}

function cell(row: HTMLTableRowElement, text: string, tag: "td" | "th" = "td"): void {
  const c = document.createElement(tag);
  c.textContent = text;
  row.append(c);
}

const replay = await replaySeed(seed);
const times = instants(replay.from, replay.to);
const jamSelect = $<HTMLSelectElement>("jam");
const slider = $<HTMLInputElement>("slider");
for (const j of replay.jams) jamSelect.append(new Option(j.title, j.slug));
slider.max = String(times.length - 1);
slider.value = slider.max;
slider.disabled = false;
$("summary").textContent =
  `${replay.events} events from the seed, ${replay.rejections.length} commands rejected by the deciders.`;

let ticket = 0;
async function render(): Promise<void> {
  const mine = ++ticket;
  const at = times[Number(slider.value)]!;
  const board = await replay.leaderboardAt(jamSelect.value, at);
  if (mine !== ticket) return;
  $("at").textContent = at;
  $("status").textContent = board.status;
  const head = $<HTMLTableSectionElement>("head");
  const rows = $<HTMLTableSectionElement>("rows");
  head.replaceChildren();
  rows.replaceChildren();
  const final = board.status === "final";
  const h = document.createElement("tr");
  for (const t of final ? ["Rank", "Team", "Score", "Ratings"] : ["Team", "Ratings"])
    cell(h, t, "th");
  head.append(h);
  for (const e of board.entries) {
    const r = document.createElement("tr");
    if (final && "rank" in e) {
      cell(r, e.ranked ? String(e.rank) : "—");
      cell(r, e.teamName);
      cell(r, String(e.score ?? "—"));
    } else cell(r, e.teamName);
    cell(r, String(e.ratingsCount));
    rows.append(r);
  }
}

jamSelect.addEventListener("change", () => void render());
slider.addEventListener("input", () => void render());
await render();
