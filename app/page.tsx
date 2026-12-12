"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { makeFrame, sampleMystery, shadowMystery, type Mystery } from "../lib/case";

type Wiring = { sda: number; scl: number; address: number; driver: string };
type Scene = "tuning" | "transmission" | "clue" | "intercept" | "verdict";

const defaultWiring: Wiring = { sda: 4, scl: 5, address: 0x3c, driver: "ssd1306" };
const frequencies = [887, 941, 1013];
const asMHz = (value: number) => (value / 10).toFixed(1);

export default function Home() {
  const [mystery, setMystery] = useState<Mystery>(sampleMystery);
  const [scene, setScene] = useState<Scene>("tuning");
  const [frequency, setFrequency] = useState(875);
  const [recorded, setRecorded] = useState<number[]>([]);
  const [pair, setPair] = useState<number[]>([]);
  const [answer, setAnswer] = useState("");
  const [interceptCode, setInterceptCode] = useState("");
  const [enteredCode, setEnteredCode] = useState("");
  const [codeError, setCodeError] = useState(false);
  const [decoded, setDecoded] = useState(false);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [linkError, setLinkError] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [wiring, setWiring] = useState<Wiring>(defaultWiring);
  const [readyFrame, setReadyFrame] = useState<string | null>(null);
  const [hardwareError, setHardwareError] = useState("");
  const [sound, setSound] = useState(false);
  const displayQueue = useRef(Promise.resolve());
  const audio = useRef<AudioContext | null>(null);

  const station = frequencies.findIndex((value) => Math.abs(value - frequency) <= 2);
  const distance = Math.min(...frequencies.map((value) => Math.abs(value - frequency)));
  const strength = Math.max(0, 10 - Math.ceil(Math.max(0, distance - 2) / 3));
  const witness = mystery.witnesses[station];
  const solved = answer === mystery.culprit;
  const lines = scene === "tuning"
    ? ["OBJECT WITNESS", `FM ${asMHz(frequency)} MHz`, "", station === -1 ? "STANDING BY" : "SIGNAL FOUND", "", "", station === -1 ? "USE BROWSER BUTTONS" : "LISTEN IN BROWSER"]
    : scene === "transmission"
      ? makeFrame(witness.name, witness.testimony, witness.question)
      : scene === "clue"
        ? makeFrame(witness.name, witness.clue, "EVIDENCE RECEIVED")
        : scene === "intercept"
          ? makeFrame("UNLISTED CHANNEL", mystery.intercepted, `CALL SIGN ${interceptCode}`)
          : makeFrame(solved ? "CASE SOLVED" : "CASE DISPUTED", mystery.reveal, "SIGNAL LOST");
  const frame = JSON.stringify({ ...wiring, lines, ...(scene === "tuning" ? { signal: strength } : {}) });
  const receiverReady = readyFrame === frame;
  const investigating = scene === "tuning" || scene === "transmission" || scene === "clue";

  function playSignal(locked: boolean) {
    if (!sound || !audio.current || audio.current.state !== "running") return;
    const context = audio.current;
    const tone = context.createOscillator();
    const volume = context.createGain();
    const now = context.currentTime;
    tone.type = "triangle";
    tone.frequency.setValueAtTime(locked ? 320 : 170, now);
    tone.frequency.exponentialRampToValueAtTime(locked ? 790 : 85, now + 0.14);
    volume.gain.setValueAtTime(0.06, now);
    volume.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    tone.connect(volume).connect(context.destination);
    tone.start(now);
    tone.stop(now + 0.18);
  }

  function tune(channel: number) {
    if (!receiverReady || !investigating) return;
    setFrequency(frequencies[channel]);
    setScene("tuning");
    playSignal(false);
  }

  function listen() {
    if (!receiverReady || scene !== "tuning" || station < 0) return;
    setScene("transmission");
    playSignal(true);
  }

  function questionWitness() {
    if (!receiverReady || scene !== "transmission" || station < 0) return;
    setRecorded((items) => items.includes(station) ? items : [...items, station]);
    setScene("clue");
    playSignal(true);
  }

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let needsDraw = true;

    function schedule(delay: number) {
      if (!active) return;
      timer = setTimeout(() => {
        displayQueue.current = displayQueue.current.then(exchange);
      }, delay);
    }

    async function exchange() {
      if (!active) return;
      const drawing = needsDraw;
      try {
        const response = await fetch("/api/display", {
          ...(drawing ? { method: "POST", headers: { "Content-Type": "application/json" }, body: frame } : {}),
          cache: "no-store",
          signal: AbortSignal.timeout(4500),
        });
        const data = await response.json();
        if (!active) return;
        if (!response.ok) throw new Error(data.error || "Unable to reach the receiver.");
        if (data.displayReady !== true) throw new Error("The OLED is unavailable. Check its wiring and power.");

        needsDraw = false;
        setReadyFrame(frame);
        setHardwareError("");
        schedule(750);
      } catch (failure) {
        if (!active) return;
        needsDraw = true;
        setReadyFrame(null);
        setHardwareError(failure instanceof Error ? failure.message : "Unable to reach the receiver.");
        schedule(1000);
      }
    }

    displayQueue.current = displayQueue.current.then(exchange);
    return () => { active = false; clearTimeout(timer); };
  }, [frame]);

  async function toggleSound() {
    if (sound) {
      setSound(false);
      return;
    }
    try {
      audio.current ??= new AudioContext();
      await audio.current.resume();
      setSound(true);
    } catch {
      setSound(false);
    }
  }

  function restart(next = mystery) {
    setMystery(next);
    setScene("tuning");
    setFrequency(875);
    setRecorded([]);
    setPair([]);
    setAnswer("");
    setInterceptCode("");
    setEnteredCode("");
    setDecoded(false);
    setCodeError(false);
    setNotes({});
    setLinkError(false);
    setError("");
  }

  function selectEvidence(index: number) {
    setLinkError(false);
    setPair((items) => items.includes(index) ? items.filter((item) => item !== index) : [...items.slice(-1), index]);
  }

  function linkEvidence() {
    if (!receiverReady || !investigating || pair.length !== 2 || recorded.length !== 3) return;
    const names = pair.map((index) => mystery.witnesses[index].name);
    if (!names.includes(mystery.linkA) || !names.includes(mystery.linkB)) {
      setLinkError(true);
      return;
    }
    setLinkError(false);
    setInterceptCode(String(1000 + crypto.getRandomValues(new Uint16Array(1))[0] % 9000));
    setScene("intercept");
    playSignal(true);
  }

  function decode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!receiverReady) return;
    if (enteredCode !== interceptCode) {
      setCodeError(true);
      return;
    }
    setCodeError(false);
    setDecoded(true);
    playSignal(true);
  }

  async function generate(photo: File) {
    setGenerating(true);
    setError("");
    try {
      const form = new FormData();
      form.append("photo", photo);
      const response = await fetch("/api/case", { method: "POST", body: form });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      restart(result.mystery);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not create a case.");
    } finally {
      setGenerating(false);
    }
  }

  function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setWiring({ sda: Number(form.get("sda")), scl: Number(form.get("scl")), address: Number(form.get("address")), driver: String(form.get("driver")) });
  }

  return (
    <main className="shell">
      <header className="masthead">
        <a href="/" className="wordmark"><span aria-hidden="true" className="brand-signal"><i /><i /><i /></span> OBJECT WITNESS</a>
        <div className="top-controls">
          <span role="status" className="hardware"><i data-live={receiverReady} />{receiverReady ? "OLED live" : hardwareError ? "OLED offline" : "Connecting receiver"}</span>
          <button className="utility" type="button" aria-pressed={sound} onClick={toggleSound}>Sound {sound ? "on" : "off"}</button>
        </div>
      </header>

      <section className="intro" aria-labelledby="case-title">
        <span className="eyebrow">Signal investigation</span>
        <h1 id="case-title">{mystery.title}</h1>
        <p>{mystery.opening}</p>
      </section>

      <div className="workspace">
        <section className="receiver" aria-labelledby="receiver-title">
          <div className="panel-top"><h2 id="receiver-title">Field receiver</h2><span className="channel-tag">{scene === "intercept" ? "UNLISTED" : scene === "verdict" ? "OFF AIR" : "FM BAND"}</span></div>
          <div className="receiver-status">
            <span className="status-light" aria-hidden="true" data-live={receiverReady} />
            <strong>{!receiverReady ? "Waiting for the physical receiver"
              : scene === "tuning" ? "Listening for witnesses"
              : scene === "transmission" ? "Witness on the air"
              : scene === "clue" ? "Evidence received"
              : scene === "intercept" ? "Private transmission received"
              : "Case closed"}</strong>
            <p>{!receiverReady ? "Connect the ESP32 and its OLED to continue."
              : scene === "tuning" ? "Choose a frequency, then listen for the witness on the OLED."
              : investigating ? "Read the OLED and write what the witness tells you on the evidence board."
              : scene === "intercept" ? "The call sign is on the physical OLED."
              : "Read the outcome on the receiver."}</p>
          </div>
          <p className="controller-hint"><strong>CONTROL IT HERE</strong><span>The OLED is read-only. Click the buttons in this receiver panel on your computer or phone.</span></p>
          {hardwareError && <p className="feedback" role="status">{hardwareError}</p>}
          {investigating && <div className="receiver-controls">
            <span className="control-label">1 · TUNE A SIGNAL</span>
            <div className="channel-controls" aria-label="Receiver channels" role="group">
              {frequencies.map((value, index) => <button key={value} className="utility" type="button"
                aria-pressed={station === index} disabled={!receiverReady} onClick={() => tune(index)}>{asMHz(value)} MHz</button>)}
            </div>
            {scene === "tuning" && (station === -1
              ? <button className="primary" disabled={!receiverReady} onClick={() => tune(0)}>1 · Tune first signal (88.7 MHz)</button>
              : <button className="primary" disabled={!receiverReady} onClick={listen}>2 · Listen to witness</button>)}
            {scene === "transmission" && <><span className="control-label">2 · ASK THE WITNESS</span><button className="primary" disabled={!receiverReady} onClick={questionWitness}>{witness.question}</button></>}
            {scene === "clue" && recorded.length < 3 && <button className="primary" disabled={!receiverReady}
              onClick={() => tune(frequencies.findIndex((_, index) => !recorded.includes(index)))}>Tune next unrecorded signal</button>}
          </div>}

          {scene === "intercept" && <div className="result">
            {decoded ? <>
              <p>Who sent the unlisted transmission?</p>
              <div className="choices">{mystery.witnesses.map((person) => <button className="utility" key={person.name} disabled={!receiverReady} onClick={() => { setAnswer(person.name); setScene("verdict"); }}>{person.name}</button>)}</div>
            </> : <>
              <form className="decoder" onSubmit={decode}>
                <label htmlFor="call-sign">Enter the call sign from the OLED</label>
                <div><input id="call-sign" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" required value={enteredCode} onChange={(event) => { setEnteredCode(event.target.value.replace(/\D/g, "")); setCodeError(false); }} /><button className="primary" type="submit" disabled={!receiverReady}>Decode</button></div>
              </form>
              {codeError && <p className="feedback" role="alert">That call sign doesn’t match the transmission.</p>}
            </>}
          </div>}
          {scene === "verdict" && <div className="result">
            <strong>{solved ? "Case solved" : "The evidence points elsewhere"}</strong>
            <p>The full resolution is on the field receiver.</p>
            <button className="utility" onClick={() => restart()}>Replay case</button>
          </div>}
        </section>

        <section className="evidence" aria-labelledby="evidence-title">
          <div className="panel-top"><h2 id="evidence-title">Evidence board</h2><span className="channel-tag">{recorded.length} / 3 recorded</span></div>
          <p className="board-instructions">Write down what each witness tells you on the OLED. Link the two statements that break the culprit’s alibi.</p>
          <div className="evidence-list">
            {mystery.witnesses.map((person, index) => {
              const available = recorded.includes(index);
              return <article className="evidence-entry" key={person.name}>
                <button type="button" className="evidence-card" aria-pressed={pair.includes(index)} disabled={!available || !investigating} onClick={() => selectEvidence(index)}>
                  <span className="evidence-frequency">{asMHz(frequencies[index])}</span>
                  <span><strong>{available ? person.name : "Unrecorded signal"}</strong><small>{available ? "Select to link this witness" : "Capture on the OLED receiver"}</small></span>
                  <span className="pin" aria-hidden="true">{pair.includes(index) ? "●" : "○"}</span>
                </button>
                {available && <textarea aria-label={`Notes for ${person.name}`} rows={2} maxLength={240} placeholder="Write what you read on the OLED…" value={notes[index] ?? ""} onChange={(event) => {
                  const value = event.target.value;
                  setNotes((current) => ({ ...current, [index]: value }));
                }} />}
              </article>;
            })}
          </div>
          <button className="primary link-button" onClick={linkEvidence} disabled={!receiverReady || pair.length !== 2 || recorded.length !== 3 || !investigating}>Compare selected clues <span aria-hidden="true">↗</span></button>
          {linkError && <p className="feedback" role="alert">Those clues don’t establish a contradiction. Try another pair.</p>}
          {(scene === "intercept" || scene === "verdict") && <p className="success" role="status">Unlisted transmission recovered.</p>}
        </section>
      </div>

      <footer className="bottom">
        <div className="case-controls">
          <label className="case-selector">Case archive <select aria-label="Case archive" value={mystery === sampleMystery ? "minute" : mystery === shadowMystery ? "shadow" : "photo"} onChange={(event) => restart(event.target.value === "shadow" ? shadowMystery : sampleMystery)}>
            <option value="minute">The Missing Minute</option>
            <option value="shadow">The Borrowed Shadow</option>
            {mystery !== sampleMystery && mystery !== shadowMystery && <option value="photo">Current photo case</option>}
          </select></label>
          <label className="utility photo" htmlFor="photo">{generating ? "Writing the case…" : "Create a case from a room photo"}
            <input id="photo" type="file" accept="image/jpeg,image/png,image/webp" disabled={generating} onChange={(event) => {
              const photo = event.target.files?.[0];
              event.target.value = "";
              if (photo) void generate(photo);
            }} />
          </label>
          {error && <p className="feedback" role="alert">{error}</p>}
        </div>
        <details className="settings">
          <summary>Hardware settings</summary>
          <form onSubmit={connect}>
            <label>SDA GPIO <input name="sda" type="number" min="0" max="21" defaultValue={defaultWiring.sda} required /></label>
            <label>SCL GPIO <input name="scl" type="number" min="0" max="21" defaultValue={defaultWiring.scl} required /></label>
            <label>Controller <select name="driver"><option value="ssd1306">SSD1306</option><option value="sh1106">SH1106</option></select></label>
            <label>Address <select name="address"><option value="60">0x3C</option><option value="61">0x3D</option></select></label>
            <button className="utility" type="submit">Reconnect display</button>
          </form>
        </details>
      </footer>
    </main>
  );
}
