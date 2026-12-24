import React from "react";
import { Button, ParameterField } from "@funkonext/ui/primitives";
import type { AskForAccount } from "../AccountGate.js";
import { apiRequest } from "../api.js";
import { endName, freePatterns, letters, patterns } from "./patterns.js";
import { bandIndex } from "./two.js";
import { WorkshopStore, type TextCheck, type WorkshopEnvironment } from "./store.js";
import { budgetText, colorCount, materialLimits, openingFit, type MaterialFields } from "./workshop.js";
import "./paracord.css";

/** Names may only be stored or written to a sheet once the server has checked them. */
const checkText: TextCheck = async (text) => {
  try {
    await apiRequest("/public/text-check", { method: "POST", body: JSON.stringify({ text }) });
    return null;
  } catch (err) {
    return err instanceof Error && err.message ? err.message : "Der Name konnte nicht geprüft werden.";
  }
};

function download(fileName: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function localStore(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const freeSetups: Array<[keyof typeof freePatterns, string, string]> = [
  ["freeFlat", "Flach flechten", "Zwei Bändel am Ring"],
  ["freeRound", "Rund flechten", "Zwei Bändel am Ring"],
  ["freeKnots", "Knoten legen", "Zwei lose Bändel"],
];

/** The Paracord workshop: lesson, practice board and free workbench, taken over from Keychain Forge 1.23. Without an account only the lessons. */
export function ParacordView({ isMember, onNeedAccount }: { isMember: boolean; onNeedAccount: AskForAccount }) {
  const [store] = React.useState(() => {
    const query = new URLSearchParams(window.location.search);
    if (!isMember) query.delete("modus");
    const env: WorkshopEnvironment = { query, storage: localStore(), checkText, download };
    return new WorkshopStore(env);
  });
  React.useSyncExternalStore(store.subscribe, store.getVersion);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const planRef = React.useRef<HTMLCanvasElement | null>(null);
  const gripsRef = React.useRef<HTMLDivElement | null>(null);
  const timelineRef = React.useRef<HTMLOListElement | null>(null);

  React.useEffect(() => store.attach(canvasRef.current!, planRef.current!, gripsRef.current!), [store]);

  React.useLayoutEffect(() => {
    const request = store.focusRequest;
    if (request) {
      store.focusRequest = null;
      for (const selector of request) {
        const node = rootRef.current?.querySelector<HTMLElement>(selector);
        if (node && !(node as HTMLButtonElement).disabled) {
          node.focus({ preventScroll: true });
          break;
        }
      }
    }
    const timeline = timelineRef.current;
    const current = timeline?.querySelector<HTMLElement>('[aria-current="step"]');
    if (timeline && current) {
      if (timeline.contains(document.activeElement) && document.activeElement !== current) current.focus({ preventScroll: true });
      timeline.scrollLeft = Math.max(0, current.offsetLeft - timeline.offsetLeft + current.offsetWidth - timeline.clientWidth + 6);
    }
  });

  const mode = store.mode;
  const free = mode === "free", learning = mode === "learn";
  const current = store.pattern();
  const placement = store.state();
  const webgl = store.webgl();
  const bench = free ? store.workbench?.view() ?? null : null;
  const material = store.material;
  const budget = budgetText(current, store.budget);
  const diameter = store.materialValues().diameter;
  const fit = store.opening ? openingFit(store.opening, diameter) : null;
  const all = store.moves.length + store.future.length;

  const materialField = (name: keyof MaterialFields, label: string, extra: { placeholder?: string } = {}) => {
    const limits = materialLimits[name as keyof typeof materialLimits];
    return (
      <ParameterField id={`fnx-cord-${name}`} label={label}>
        <input
          id={`fnx-cord-${name}`} className="fnx-input" type="number" inputMode="decimal" name={name}
          min={limits.min} max={limits.max} step={limits.step} required={limits.required}
          value={material[name]} onChange={(e) => store.setMaterialField(name, e.target.value)} {...extra}
        />
      </ParameterField>
    );
  };

  const lesson = learning ? store.lesson() : null;
  const practice = mode === "practice" ? store.practice() : null;

  return (
    <div className="fnx-cord-page" ref={rootRef}>
      <header className="fnx-cord-hero">
        <div>
          <h1>Paracord-Werkstatt</h1>
          <p>Verfolge jeden Strang in 3D, plane deinen Zuschnitt und probiere eigene Knüpfmuster aus.</p>
        </div>
        <div className="fnx-cord-mode" role="group" aria-label="Arbeitsbereich">
          {([["learn", "Anleitung"], ["practice", "Übungsbrett"], ["free", "Freies Flechten"]] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={mode === id} onClick={() => (isMember || id === "learn" ? store.setMode(id) : onNeedAccount(id === "free" ? "/paracord?modus=frei" : "/paracord"))}>{label}</button>
          ))}
        </div>
      </header>

      <div className={`fnx-cord-layout${free ? " is-free" : ""}`}>
        <section className="fnx-cord-panel fnx-cord-patterns" aria-labelledby="fnx-cord-pattern-heading">
          <h2 id="fnx-cord-pattern-heading">{free ? "Aufbau wählen" : "Muster wählen"}</h2>
          {!free && (
            <>
              <div className="fnx-field fnx-cord-filter">
                <label htmlFor="fnx-cord-filter">Techniken anzeigen</label>
                <select id="fnx-cord-filter" className="fnx-select" value={store.filter} onChange={(e) => store.setFilter(e.target.value as "all" | "two" | "knots")}>
                  <option value="all">Alle Techniken</option>
                  <option value="two">Mit zwei Bändeln</option>
                  <option value="knots">Knoten</option>
                </select>
              </div>
              <div className="fnx-cord-pattern-list">
                {Object.entries(patterns).map(([id, entry]) => (
                  <button
                    key={id} type="button" className="fnx-cord-pattern" aria-pressed={store.selection === id} hidden={store.patternHidden(id)}
                    onClick={() => { if (id !== store.selection) store.selectPattern(id); }}
                  >
                    <strong>{entry.name}</strong>
                    <span>{entry.subtitle}</span>
                  </button>
                ))}
              </div>
            </>
          )}
          {free && (
            <div className="fnx-cord-setups" role="group" aria-label="Startaufbau">
              {freeSetups.map(([id, title, note]) => (
                <button key={id} type="button" aria-pressed={store.freeSelection === id} onClick={() => { if (id !== store.freeSelection) store.selectPattern(id); }}>
                  <span>{title}</span>
                  <small>{note}</small>
                </button>
              ))}
            </div>
          )}
          {current.folded && <p className="fnx-cord-help fnx-cord-setup-note">Zwei Bändel, vier Enden. A1 und A2 gehören zu Bändel A, B1 und B2 zu Bändel B.</p>}
          <div className="fnx-cord-colors" role="group" aria-label="Strangfarben">
            {Array.from({ length: colorCount(current) }, (_, index) => (
              <label key={index}>
                {current.type === "knots" && index === 2 ? "Kern" : (current.folded || current.type === "reef" || current.type === "overhand" ? "Bändel " : "Strang ") + letters[index]}
                <input type="color" value={store.colors[index]} onChange={(e) => store.setColor(index, e.target.value)} />
              </label>
            ))}
          </div>
          {!free && (
            <p className="fnx-cord-help fnx-cord-source">
              Quelle: <a href={current.source[1]} target="_blank" rel="noopener noreferrer">{current.source[0]}</a>
              {current.type === "knots" && (
                <> · <a href="https://www.shopgiraa.com/blogs/news/how-to-make-a-paracord-keychain" target="_blank" rel="noopener noreferrer">Ankerstich am Ring</a></>
              )}
            </p>
          )}
        </section>

        <section className="fnx-cord-work" aria-labelledby="fnx-cord-scene-title">
          {free && store.workbench && (
            <div className="fnx-cord-bench-tools">
              <label>
                <input type="checkbox" checked={store.workbench.snap} onChange={(e) => store.workbench?.setSnap(e.target.checked)} /> Ziele einrasten
              </label>
              <div className="fnx-cord-layers" role="group" aria-label="Schnurlage beim Ziehen">
                {([[0, "Ebene halten", "E", null], [1, "Vorne", "V", "V"], [-1, "Hinten", "H", "H"]] as const).map(([depth, label, key, shown]) => (
                  <Button key={depth} size="sm" aria-pressed={store.workbench?.layer === depth} aria-keyshortcuts={key} onClick={() => store.workbench?.setLayer(depth)}>
                    {label}{shown && <kbd>{shown}</kbd>}
                  </Button>
                ))}
              </div>
            </div>
          )}
          <div className={`fnx-cord-stage${webgl ? "" : " is-plan-only"}`} data-motion={store.motionStatus}>
            <canvas
              ref={canvasRef} tabIndex={0} hidden={store.view !== "3d"}
              aria-label="Drehbare 3D-Knüpfansicht. Pfeiltasten zum Drehen, Plus und Minus zum Zoomen."
            />
            <canvas ref={planRef} role="img" aria-label="Draufsicht der Stränge" hidden={store.view !== "2d"} />
            <div ref={gripsRef} className="fnx-cord-grips" role="group" aria-label="Schnurenden" hidden={!free} />
            <div className="fnx-cord-stage-top">
              <h2 id="fnx-cord-scene-title">{current.name}</h2>
              <div className="fnx-hud-pill fnx-cord-views" role="group" aria-label="Ansicht">
                <button type="button" className={`fnx-hud-btn${store.view === "3d" ? " is-active" : ""}`} aria-pressed={store.view === "3d"} disabled={!webgl} onClick={() => store.setView("3d")}>3D</button>
                <button type="button" className={`fnx-hud-btn${store.view === "2d" ? " is-active" : ""}`} aria-pressed={store.view === "2d"} onClick={() => store.setView("2d")}>Draufsicht</button>
                <button type="button" className="fnx-hud-btn" aria-label="3D-Seitenansicht" disabled={!webgl} onClick={() => store.look("side")}>Seite</button>
                <button type="button" className="fnx-hud-btn" aria-label="3D-Rückansicht" disabled={!webgl} onClick={() => store.look("back")}>Hinten</button>
                <button type="button" className="fnx-hud-btn" title="3D-Ansicht zurücksetzen" aria-label="3D-Ansicht zurücksetzen" disabled={store.view !== "3d"} onClick={() => store.resetView()}>⤢</button>
              </div>
            </div>
            {store.focusAvailable() && (
              <button type="button" className="fnx-cord-focus" aria-pressed={store.ringFocused()} onClick={() => store.toggleRingFocus()}>
                {store.ringFocused() ? "Ganzes Muster" : "Ringdetail"}
              </button>
            )}
            {!free && placement.rows.length > 0 && (
              <button type="button" className="fnx-cord-focus fnx-cord-tension" aria-pressed={Boolean(store.compact)} onClick={() => store.toggleTension()}>
                {store.compact ? "Lockere Ansicht" : "Festziehen"}
              </button>
            )}
            <p className="fnx-cord-stage-hint">{store.sceneHint()}</p>
          </div>

          {lesson && (
            <div className="fnx-cord-panel fnx-cord-lesson">
              <div className="fnx-cord-step-meta">
                <span>{lesson.counter}</span>
                <button type="button" className="fnx-link-btn" disabled={store.step === 0} onClick={() => store.replayStep()}>
                  {store.step > 0 ? "Zug wiederholen" : "Fadenweg zeigen"}
                </button>
              </div>
              <h3>{lesson.title}</h3>
              <p aria-live="polite">{lesson.description}</p>
              <label className="fnx-cord-sr-only" htmlFor="fnx-cord-step">Schritt wählen</label>
              <input
                id="fnx-cord-step" type="range" min={0} max={lesson.max} value={store.step}
                aria-valuetext={store.step ? lesson.counter : "Vorbereitung"} onChange={(e) => store.setStep(e.target.valueAsNumber)}
              />
              <div className="fnx-cord-controls">
                <Button disabled={store.step === 0} onClick={() => store.previousStep()}>Zurück</Button>
                <Button aria-pressed={store.playing} onClick={() => store.play()}>{store.playing ? "Pause" : "Abspielen"}</Button>
                <label className="fnx-cord-speed">
                  <span>Tempo</span>
                  <select className="fnx-select" value={store.speed} onChange={(e) => store.setSpeed(Number(e.target.value))}>
                    <option value={0.5}>0,5×</option>
                    <option value={1}>1×</option>
                    <option value={1.5}>1,5×</option>
                    <option value={2}>2×</option>
                  </select>
                </label>
                <Button variant="primary" className="fnx-cord-next" disabled={store.step === lesson.max} onClick={() => store.nextStep()}>Weiter</Button>
              </div>
            </div>
          )}

          {practice && (
            <div className="fnx-cord-panel fnx-cord-lesson">
              <div className="fnx-cord-step-meta">
                <span>{practice.count}</span>
                <button type="button" className="fnx-link-btn" disabled={practice.limited} onClick={() => store.showHint()}>Nächster Zug der Vorlage</button>
              </div>
              <h3>{practice.title}</h3>
              <p aria-live="polite">{practice.description}</p>
              <div
                className={`fnx-cord-ends${practice.round ? " is-wheel" : ""}`} role="group"
                aria-label={practice.round ? "Strangenden am runden Geflecht" : "Strangenden von links nach rechts"}
              >
                {placement.order.map((index, lane) => (
                  <button
                    key={index} type="button" className="fnx-cord-end" disabled={practice.endsDisabled} aria-pressed={index === store.selectedStrand}
                    onClick={() => store.chooseEnd(index)}
                  >
                    <i aria-hidden="true" style={{ backgroundColor: store.colors[bandIndex(current, index)] }} />
                    {(current.folded ? "Ende " : "Strang ") + endName(current, index)}
                    {practice.round && <small>{["Hinten", "Rechts", "Vorn", "Links"][lane]}</small>}
                  </button>
                ))}
              </div>
              <div className="fnx-cord-choices">
                {practice.pairs && (
                  <div className="fnx-field">
                    <label htmlFor="fnx-cord-pair">Strangpaar</label>
                    <select id="fnx-cord-pair" className="fnx-select" value={store.chosenPair} onChange={(e) => store.setChosenPair(Number(e.target.value))}>
                      {placement.order.slice(0, -1).map((index, pair) => (
                        <option key={pair} value={pair}>{endName(current, index) + " / " + endName(current, placement.order[pair + 1]!)}</option>
                      ))}
                    </select>
                  </div>
                )}
                {practice.actions.map(([label, action]) => (
                  <Button key={action} variant="primary" data-move={action} onClick={() => store.runMove(action)}>{label}</Button>
                ))}
              </div>
              <div className="fnx-cord-controls">
                <Button data-undo-move disabled={!store.moves.length} onClick={() => store.undoMove()}>Rückgängig</Button>
                <Button disabled={!store.moves.length} onClick={() => store.clearMoves()}>Neu beginnen</Button>
                <Button disabled={!store.moves.length} onClick={() => store.replayStep()}>Zug wiederholen</Button>
              </div>
            </div>
          )}

          {free && bench && (
            <section className="fnx-cord-bench" aria-label="Freie Werkbank">
              <div className="fnx-cord-bench-action">
                <div className="fnx-cord-bench-text">
                  <h3>{bench.title}</h3>
                  <p aria-live="polite">{bench.prompt}</p>
                </div>
                {bench.options.length > 0 && (
                  <div className="fnx-cord-bench-options">
                    {bench.options.map((option, index) => (
                      <Button key={index} size="sm" data-choice={index} aria-pressed={option.pressed ?? undefined} onClick={() => store.workbench?.choose(index)}>
                        {option.label}
                      </Button>
                    ))}
                  </div>
                )}
                {bench.showConfirm && (
                  <div className="fnx-cord-bench-confirm">
                    <Button size="sm" onClick={() => store.workbench?.cancel(true)}>Verwerfen</Button>
                    {bench.showApply && <Button size="sm" variant="primary" data-bench-apply onClick={() => store.workbench?.applyChoice()}>Zug übernehmen</Button>}
                  </div>
                )}
              </div>
              <div className="fnx-cord-history">
                <div className="fnx-cord-history-top">
                  <h3>
                    Flechtverlauf{" "}
                    <span>{store.moves.length < all ? store.moves.length + " von " + all : store.moves.length + (store.moves.length === 1 ? " Zug" : " Züge")}</span>
                  </h3>
                  <div className="fnx-cord-history-buttons">
                    <Button size="sm" aria-label="Rückgängig" title="Rückgängig" disabled={!store.moves.length} onClick={() => store.visit(store.moves.length - 1)}>↶</Button>
                    <Button size="sm" aria-label="Wiederherstellen" title="Wiederherstellen" disabled={!store.future.length} onClick={() => store.visit(store.moves.length + 1)}>↷</Button>
                  </div>
                </div>
                <ol ref={timelineRef} className="fnx-cord-timeline" aria-label="Bearbeitungsstände">
                  {bench.timeline.map((entry, i) => (
                    <li key={i}>
                      <button type="button" aria-current={entry.current ? "step" : undefined} data-future={entry.future || undefined} onClick={() => store.visit(i)}>
                        {entry.label}
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            </section>
          )}
        </section>

        <aside className="fnx-cord-panel fnx-cord-material" aria-labelledby="fnx-cord-material-heading">
          <h2 id="fnx-cord-material-heading">{free ? "Eigenschaften" : "Schnurlänge"}</h2>
          {free && (
            <div className="fnx-cord-tension-control">
              <label htmlFor="fnx-cord-tension">
                <span>Festziehen</span>
                <output htmlFor="fnx-cord-tension">{Math.round(store.compact * 100) + " %"}</output>
              </label>
              <input
                id="fnx-cord-tension" type="range" min={0} max={100} step={1} value={Math.round(store.compact * 100)} disabled={!placement.rows.length}
                onChange={(e) => store.setTension(e.target.valueAsNumber / 100, false)}
                onPointerUp={(e) => store.setTension(e.currentTarget.valueAsNumber / 100, true)}
                onKeyUp={(e) => store.setTension(e.currentTarget.valueAsNumber / 100, true)}
              />
              <small><span>Locker</span><span>Straff</span></small>
            </div>
          )}
          <details className={`fnx-cord-calculator${free ? " is-collapsible" : ""}`} open={store.benchMaterialOpen} onToggle={(e) => {
            if (e.currentTarget.open !== store.benchMaterialOpen) store.setBenchMaterialOpen(e.currentTarget.open);
          }}>
            <summary>Schnurlänge und Zuschnitt</summary>
            <form onSubmit={(e) => e.preventDefault()}>
              <ParameterField id="fnx-cord-preset" label="Projekt">
                <select id="fnx-cord-preset" className="fnx-select" value={material.preset} onChange={(e) => store.setMaterialField("preset", e.target.value)}>
                  <option value="keyring">Schlüsselanhänger</option>
                  <option value="zipper">Reißverschluss-Zipper</option>
                  <option value="bracelet">Armband</option>
                  <option value="custom">Eigene Maße</option>
                </select>
              </ParameterField>
              <div className="fnx-cord-fields">
                {materialField("weaveLength", "Knüpflänge (cm)")}
                {materialField("diameter", "Schnur-Ø (mm)")}
              </div>
              {materialField("allowance", "Zugabe je Arbeitsende (cm)")}
              <output className="fnx-cord-total" aria-live="polite">
                {budget.total}
                {budget.method && <small>{budget.method}</small>}
              </output>
              <p className="fnx-cord-help">{budget.cutList}</p>
              <details className="fnx-cord-calibration">
                <summary>Mit Probestück kalibrieren</summary>
                <p className="fnx-cord-help">Gib die Länge deiner fertigen Probe und den gesamten Schnurverbrauch ein. Zähle beim Verbrauch die eingebundenen Kernstränge mit und lasse lose Enden weg.</p>
                <div className="fnx-cord-fields">
                  {materialField("sampleLength", "Probe (cm)", { placeholder: "z. B. 5" })}
                  {materialField("sampleCord", "Verbraucht (cm)", { placeholder: "z. B. 60" })}
                </div>
              </details>
              <p className="fnx-cord-help">
                Der Bedarf hängt von Schnur, Zug und Knüpfstil ab. Die Knüpflänge umfasst das Geflecht. Gib benötigte Länge für Befestigung und Enden als Zugabe an.{" "}
                <a href="https://www.paracordplanet.com/content/jeep-grab-handles.pdf#page=4" target="_blank" rel="noopener noreferrer">Cobra-Richtwert</a>
              </p>
            </form>
            {fit && (
              <section className="fnx-cord-opening" aria-labelledby="fnx-cord-opening-heading">
                <h3 id="fnx-cord-opening-heading">Öse aus dem Schlüsselanhänger</h3>
                <p>{fit.details}</p>
                <p className="fnx-cord-help" data-fits={fit.fits === null ? undefined : String(fit.fits)}>{fit.text}</p>
              </section>
            )}
          </details>
          {!learning && (
            <section className="fnx-cord-saved" aria-labelledby="fnx-cord-saved-heading">
              <h3 id="fnx-cord-saved-heading">Eigene Muster</h3>
              <form onSubmit={(e) => { e.preventDefault(); void store.savePattern(); }}>
                <ParameterField id="fnx-cord-title" label="Mustername">
                  <input
                    id="fnx-cord-title" className="fnx-input" name="title" maxLength={56} required placeholder="z. B. Herbstspirale"
                    value={store.titleInput} onChange={(e) => store.setTitleInput(e.target.value)}
                  />
                </ParameterField>
                <Button type="submit" variant="primary" disabled={store.saveDisabled() || store.busy}>Muster speichern</Button>
              </form>
              {store.saved.length > 0 && (
                <ul className="fnx-cord-saved-list" aria-label="Gespeicherte Muster">
                  {store.saved.map((item, index) => (
                    <li key={index}>
                      <Button size="sm" title={item.name} onClick={() => store.loadSaved(index)}>{item.name}</Button>
                      <button type="button" className="fnx-cord-remove" aria-label={`„${item.name}“ löschen`} onClick={() => store.removeSaved(index)}>×</button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          <Button className="fnx-cord-download" disabled={store.downloadDisabled() || store.busy} onClick={() => (isMember ? void store.downloadRecipe() : onNeedAccount("/paracord"))}>
            Musterzettel herunterladen
          </Button>
          <p className="fnx-cord-help fnx-cord-message" role="status">{store.message ?? ""}</p>
        </aside>
      </div>
    </div>
  );
}
