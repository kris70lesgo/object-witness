import { randomUUID } from "node:crypto";
import { ReadlineParser, SerialPort } from "serialport";
import { z } from "zod";

export const runtime = "nodejs";

const pin = z.number().int().refine((value) => (value >= 0 && value <= 11 && value !== 9) || value === 20 || value === 21);
const frame = z.object({
  lines: z.array(z.string().regex(/^[ -~]{0,21}$/)).length(7),
  sda: pin,
  scl: pin,
  address: z.union([z.literal(60), z.literal(61)]),
  driver: z.enum(["ssd1306", "sh1106"]),
  signal: z.number().int().min(0).max(10).optional(),
}).refine((value) => value.sda !== value.scl);
type DeviceReply = { status: string; taps?: number; holds?: number; displayReady?: boolean };
let pending: Promise<unknown> = Promise.resolve();

async function sendCommand(payload: { type: "ping" } | ({ type: "draw" } & z.infer<typeof frame>)) {
  const ports = await SerialPort.list();
  const candidates = ports.filter((port) => port.vendorId?.toLowerCase() === "303a");
  const path = process.env.ESP32_PORT || (candidates.length === 1 ? candidates[0].path.replace(/^\/dev\/tty\./, "/dev/cu.") : null);
  if (!path) throw new Error("Connect one Espressif USB board, or set ESP32_PORT in .env.local.");

  const port = new SerialPort({ path, baudRate: 115200, autoOpen: false });
  const id = randomUUID();
  const reader = port.pipe(new ReadlineParser({ delimiter: "\n" }));
  const result = await new Promise<DeviceReply>((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error("The ESP32 firmware did not respond.")), 2500);

    function finish(error?: Error | null, reply?: DeviceReply) {
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(reply ?? { status: "" });
    }

    port.on("error", finish);
    reader.on("data", (line: string) => {
      try {
        const reply = JSON.parse(line);
        if (reply.id === id) finish(null, reply);
      } catch {
        // Bootloader messages are not frame acknowledgements.
      }
    });

    port.open((error) => {
      if (error) return finish(error);
      port.write(JSON.stringify({ id, ...payload }) + "\n", (writeError) => {
        if (writeError) finish(writeError);
      });
    });
  }).finally(async () => {
    if (port.isOpen) await new Promise<void>((resolve) => port.close(() => resolve()));
  });
  if (result.status !== (payload.type === "ping" ? "ready" : "drawn")) {
    throw new Error(result.status || "The ESP32 did not acknowledge the command.");
  }
  return { status: result.status, taps: result.taps, holds: result.holds, displayReady: result.displayReady };
}

async function send(payload: Parameters<typeof sendCommand>[0]) {
  const command = pending.then(() => sendCommand(payload));
  pending = command.catch(() => {});
  try {
    return Response.json(await command);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Hardware connection failed." }, { status: 503 });
  }
}

export async function GET() {
  return send({ type: "ping" });
}

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return Response.json({ error: "Send a JSON display frame." }, { status: 415 });
  }

  const payload = frame.safeParse(await request.json().catch(() => null));
  if (!payload.success) return Response.json({ error: "Check the OLED pins, address, and display settings." }, { status: 400 });

  return send({ type: "draw", ...payload.data });
}
