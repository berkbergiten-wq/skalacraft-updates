#!/usr/bin/env node
// SkalaCraft güncelleme yayını: derlenmiş bir oyun klasörünü sürüm dosyasına (manifest) çevirir.
//
//   node tools/publish.js --game ffn --version 2.1.2 --dir "<derleme klasörü>" --exe "MahalledenArkadaslar.exe"
//
// - Klasördeki her dosyanın SHA-256 özeti çıkar. Bir önceki sürümde aynı özetle duran dosya yeniden yüklenmez.
// - Değişen dosyalar 1,5 GB'lık dilimler hâlinde gzip'lenip "<oyun>-<sürüm>" GitHub sürümüne (release) yüklenir.
// - Önce dosyalar yüklenir, sonra <oyun>/manifest.json bu depoya yazılıp gönderilir (oyunlar eksik dosya görmez).
// - Kurulu sürüm listesi derleme klasörüne skalacraft_files.json olarak da yazılır: zip'i bundan sonra al.
// İlk sürüm (önceki manifest yoksa) dosya yüklemez: o sürüm zaten zip olarak dağıtılır. --upload-all hepsini yükler.
// --dry: hiçbir şey yüklemez/göndermez, yalnız klasöre skalacraft_files.json yazar ve özeti gösterir.
// Oyunlar: ffn, btv (Unity; oyun klasörünün tamamı) · partypop, partypop2 (Electron; resources/app klasörü).
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const { pipeline } = require("node:stream/promises");
const { execFileSync } = require("node:child_process");

const REPO = "berkbergiten-wq/skalacraft-updates";
const SLICE = 1.5 * 1024 * 1024 * 1024;
const root = path.resolve(__dirname, "..");

function arg(name, fallback) {
  const i = process.argv.indexOf("--" + name);
  return i > 0 && i + 1 < process.argv.length ? process.argv[i + 1] : fallback;
}
const flag = (name) => process.argv.includes("--" + name);

const game = arg("game");
const version = arg("version");
const dir = arg("dir");
const exe = arg("exe", "");
const dry = flag("dry");
const uploadAll = flag("upload-all");
if (!game || !version || !dir) {
  console.error("kullanım: node tools/publish.js --game <ffn|btv|partypop|partypop2> --version <x.y.z> --dir <klasör> [--exe <ad.exe>] [--upload-all] [--dry]");
  process.exit(2);
}
if (!fs.existsSync(dir)) throw new Error("klasör yok: " + dir);

const SKIP = [/(^|\/)skalacraft_files\.json$/i, /(^|\/)_skalacraft_update(\/|$)/i, /_BurstDebugInformation_DoNotShip(\/|$)/i, /(^|\/)Player(-prev)?\.log$/i];

function walk(base, relative = "") {
  const out = [];
  for (const entry of fs.readdirSync(path.join(base, relative), { withFileTypes: true })) {
    const rel = relative ? relative + "/" + entry.name : entry.name;
    if (SKIP.some((re) => re.test(rel))) continue;
    if (entry.isDirectory()) out.push(...walk(base, rel));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

async function sha256(file) {
  const hash = crypto.createHash("sha256");
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest("hex");
}

async function gzipSlice(file, start, end, target) {
  await pipeline(fs.createReadStream(file, { start, end: end - 1 }), zlib.createGzip({ level: 6 }), fs.createWriteStream(target));
  return fs.statSync(target).size;
}

function compare(a, b) {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

(async () => {
  const manifestFile = path.join(root, game, "manifest.json");
  const previous = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, "utf8")) : null;
  if (previous && compare(version, previous.version) <= 0) throw new Error(`sürüm ${version} öncekinden (${previous.version}) büyük olmalı`);
  const before = new Map((previous?.files || []).map((f) => [f.path, f]));
  const tag = `${game}-${version}`;
  const work = path.join(root, ".work", tag);
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });

  const files = walk(dir).sort();
  const entries = [];
  const uploads = [];
  let changedBytes = 0, uploadBytes = 0;
  for (const rel of files) {
    const full = path.join(dir, rel);
    const size = fs.statSync(full).size;
    const sha = await sha256(full);
    const old = before.get(rel);
    let parts = [];
    if (old && old.sha256 === sha) parts = old.parts || [];
    else if (previous || uploadAll) {
      changedBytes += size;
      for (let start = 0, i = 0; start < size || (size === 0 && i === 0); start += SLICE, i++) {
        const name = `${tag}-${sha.slice(0, 16)}-${i}.gz`;
        const target = path.join(work, name);
        const packed = await gzipSlice(full, start, Math.min(size, start + SLICE), target);
        if (!uploads.includes(target)) uploads.push(target); // aynı içerikli dosyalar tek parça paylaşır
        uploadBytes += packed;
        parts.push({ url: `https://github.com/${REPO}/releases/download/${tag}/${name}`, size: packed });
        if (size === 0) break;
      }
      console.log(`  değişti: ${rel} (${(size / 1048576).toFixed(1)} MB)`);
    }
    entries.push({ path: rel, size, sha256: sha, parts });
  }
  const manifest = { game, version, exe, files: entries };
  console.log(`${files.length} dosya; değişen ${(changedBytes / 1048576).toFixed(1)} MB, yüklenecek ${(uploadBytes / 1048576).toFixed(1)} MB (${uploads.length} parça)`);

  fs.writeFileSync(path.join(dir, "skalacraft_files.json"), JSON.stringify(manifest, null, 1));
  if (dry) { console.log("--dry: yalnız skalacraft_files.json yazıldı"); return; }

  const gh = (...args) => execFileSync("gh", args, { stdio: "inherit" });
  if (uploads.length) {
    let exists = true; // yarıda kalmış bir yayın kaldığı yerden sürer
    try { execFileSync("gh", ["release", "view", tag, "--repo", REPO], { stdio: "ignore" }); } catch { exists = false; }
    if (!exists) gh("release", "create", tag, "--repo", REPO, "--title", tag, "--notes", `${game} ${version} güncelleme dosyaları`);
    for (let i = 0; i < uploads.length; i += 10) gh("release", "upload", tag, ...uploads.slice(i, i + 10), "--repo", REPO, "--clobber");
  }
  fs.mkdirSync(path.dirname(manifestFile), { recursive: true });
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 1));
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "inherit" });
  git("add", path.join(game, "manifest.json"));
  git("commit", "-m", `${game} ${version}`);
  git("push", "origin", "HEAD:main");
  fs.rmSync(work, { recursive: true, force: true });
  console.log(`yayında: ${game} ${version}`);
})().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
