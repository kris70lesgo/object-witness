import { createLibrary, createParser, defineComponent, isElementNode } from "@openuidev/lang-core";
import { z } from "zod";

const shortText = (max: number) => z.string().trim().min(1).max(max);
const witnessProps = z.object({
  name: shortText(21),
  testimony: shortText(70),
  question: shortText(14),
  clue: shortText(70),
});
type Witness = z.infer<typeof witnessProps>;

const WitnessCard = defineComponent({
  name: "Witness",
  props: witnessProps,
  description: "An object that can be questioned. Names are short and distinct. The question is an action label.",
  component: null,
});
const CaseFile = defineComponent({
  name: "CaseFile",
  props: z.object({
    title: shortText(35),
    opening: shortText(80),
    witnesses: z.array(WitnessCard.ref).length(3),
    linkA: shortText(21),
    linkB: shortText(21),
    intercepted: shortText(82),
    culprit: shortText(21),
    reveal: shortText(90),
  }),
  description: "A mystery with three witnesses, two witnesses whose clues jointly contradict the culprit, a hidden radio intercept, and a sealed resolution. linkA, linkB, and culprit exactly match three different witness names.",
  component: null,
});

export interface Mystery {
  title: string;
  opening: string;
  witnesses: Witness[];
  linkA: string;
  linkB: string;
  intercepted: string;
  culprit: string;
  reveal: string;
}

export const sampleSource = [
  'root = CaseFile("The Missing Minute", "At 00:17 the room lost a whole minute. Three objects were listening.", [clock, radio, lamp], "Wall Clock", "Desk Lamp", "00:17 / BATTERY ON / UPLINK SENT / TIME OFFSET +60S", "Pocket Radio", "The radio ran on a battery. Its broadcast stole a minute from the room.")',
  'clock = Witness("Wall Clock", "Every clock in the room jumped from 00:17 to 00:18.", "CHECK THE TIME", "At 00:17 I logged a battery-powered signal from a brass antenna.")',
  'radio = Witness("Pocket Radio", "I was unplugged before 00:17. I could not have sent anything.", "CHECK THE PLUG", "The plug was cold. There was a faint click under the casing.")',
  'lamp = Witness("Desk Lamp", "There was a blue flash just before we lost the minute.", "TRACE FLASH", "The only brass antenna here belongs to the pocket radio behind me.")',
].join("\n");

const library = createLibrary({ root: "CaseFile", components: [CaseFile, WitnessCard] });
const parser = createParser(library.toJSONSchema(), "CaseFile");

export const casePrompt = library.prompt({
  preamble: "Write an eerie radio mystery about three ordinary objects visibly present in the room photo. Pick a fictional, low-stakes supernatural incident that fits the scene.",
  additionalRules: [
    "Return only one complete OpenUI Lang CaseFile program. No Markdown fences.",
    "Use exactly three identifiable objects with unique names. One is the culprit.",
    "The culprit's initial testimony gives an alibi. The other two witnesses' clues together refute it. Use these witness names as linkA and linkB. Make both clues necessary to explain why the alibi fails.",
    "The intercepted line is a raw radio log that corroborates the deduction. Keep it at most 82 characters and write it as terse fragments separated by slashes.",
    "Object names at most 21 characters, opening 80, testimony 70, clue 70, question 14, reveal 90. Use plain English ASCII. Do not state the culprit in the opening.",
    "Use compact conversational text suitable for a one-inch screen. The question is a short, specific button label.",
  ],
  examples: [sampleSource],
});

export function parseCase(source: string): Mystery {
  const parsed = parser.parse(source.trim().replace(/^```(?:openui-lang)?\s*|\s*```$/g, ""));
  const root = parsed.root;
  if (!root || root.typeName !== "CaseFile" || parsed.meta.incomplete || parsed.meta.errors.length || parsed.meta.unresolved.length) {
    throw new Error("OpenUI did not return a complete case.");
  }

  const file = CaseFile.props.omit({ witnesses: true }).parse(root.props);
  const witnesses = z.array(z.unknown()).length(3).parse(root.props.witnesses).map((node) => {
    if (!isElementNode(node) || node.typeName !== "Witness") throw new Error("Invalid witness.");
    return witnessProps.parse(node.props);
  });
  const names = new Set(witnesses.map((witness) => witness.name));
  const roles = new Set([file.culprit, file.linkA, file.linkB]);
  if (names.size !== 3 || roles.size !== 3 || [...roles].some((role) => !names.has(role))) {
    throw new Error("The case needs a distinct culprit and two corroborating witnesses.");
  }
  return { ...file, witnesses };
}

export const sampleMystery = parseCase(sampleSource);

export const shadowMystery = parseCase([
  'root = CaseFile("The Borrowed Shadow", "At sunset, every shadow vanished except one. It moved on its own.", [mirror, plant, projector], "Window Mirror", "Potted Fern", "18:42 / LENS OPEN / SHADOW CAPTURE OK", "Old Projector", "The projector recorded the shadows at sunset and replayed them as one.")',
  'mirror = Witness("Window Mirror", "I reflected someone moving, but there was nobody there.", "REPLAY FLASH", "The shadow passed through a lens before it reached the wall.")',
  'plant = Witness("Potted Fern", "I felt a warm draft just when the room went still.", "FOLLOW HEAT", "The projector was the only object with a lens pointed at that wall.")',
  'projector = Witness("Old Projector", "My lens cap was on at sunset. The room was already dark.", "CHECK THE CAP", "My lens cap is here on the shelf. It must have fallen off later.")',
].join("\n"));

export function makeFrame(title: string, copy: string, actions: string) {
  const ascii = (value: string) => value.normalize("NFKD").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^ -~]/g, " ");
  const words = ascii(copy).trim().split(/\s+/).flatMap((word) => word.match(/.{1,21}/g) ?? []);
  const lines: string[] = [];
  for (const word of words) {
    const last = lines.at(-1) ?? "";
    if (last && last.length + word.length + 1 <= 21) lines[lines.length - 1] = last + " " + word;
    else lines.push(word);
  }
  // The OLED can fit five lines between its heading and its action row.
  const body = lines.slice(0, 5);
  if (lines.length > 5) body[4] = body[4].slice(0, 18) + "...";
  return [ascii(title).toUpperCase().slice(0, 21), ...body, ...Array(5 - body.length).fill(""), ascii(actions).slice(0, 21)];
}
