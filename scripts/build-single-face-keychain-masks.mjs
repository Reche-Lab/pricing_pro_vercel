import { readFile, writeFile, copyFile, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const run = promisify(execFile);
const root = new URL("../public/mockups/chaveiro-uma-face-v1/", import.meta.url);
const source = new URL("../assets/mockup-sources/chaveiro-uma-face-v1/", import.meta.url);
const model = JSON.parse(await readFile(new URL("modelo.json", root), "utf8"));
sharp.concurrency(1);
// Photographs come from image_gen unchanged; only deterministic alpha masks are built here.
for (const [side, name] of [["front", "frente"], ["back", "verso"]]) {
  const original = new URL(`${name}.png`, source);
  const { width, height, hasAlpha } = await sharp(await readFile(original)).metadata();
  if (width !== 1254 || height !== 1254 || !hasAlpha) throw new Error("Expected a 1254px transparent source photograph.");
  await copyFile(original, new URL(`base-${name}.png`, root));
  const face = model[side];
  const mask = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${side === "front" ? `<ellipse cx="${(face.x + face.width / 2) * width}" cy="${(face.y + face.height / 2) * height}" rx="${face.width * width / 2}" ry="${face.height * height / 2}" fill="white"/>` : ""}</svg>`;
  await sharp(Buffer.from(mask)).png({ compressionLevel: 9 }).toFile(fileURLToPath(new URL(`mascara-${name}.png`, root)));
  await sharp({ create: { width, height, channels: 4, background: "transparent" } }).png({ compressionLevel: 9 }).toFile(fileURLToPath(new URL(`acabamento-${name}.png`, root)));
}
await copyFile(new URL("origem.json", source), new URL("origem.json", root));
await writeFile(new URL("LEIA-ME.txt", root), "Chaveiro de uma face\n\nFrente com arte, argola e corrente. Verso metalico sem personalizacao.\nO fundo transparente e as ferragens pertencem somente a simulacao.\nAs dimensoes de seguranca, sangria e corte continuam sendo as do produto.\nMantenha Duas faces personalizadas desmarcado: cada unidade imprime uma arte.\nAs fotografias foram recriadas com image_gen a partir da referencia da loja.\nModelo ilustrativo: confira o acabamento com uma peca fisica.\nPara reproduzir as mascaras, execute scripts/build-single-face-keychain-masks.mjs.\n");
const archive = fileURLToPath(new URL("kit-chaveiro-uma-face.zip", root));
await rm(archive, { force: true });
await run("zip", ["-q", "-X", "-j", archive, ...["base-frente.png", "base-verso.png", "mascara-frente.png", "mascara-verso.png", "acabamento-frente.png", "acabamento-verso.png", "modelo.json", "origem.json", "LEIA-ME.txt"].map(name => fileURLToPath(new URL(name, root)))]);
console.log("Single-face keychain: unchanged photographs, calibrated masks and downloadable kit ready.");
