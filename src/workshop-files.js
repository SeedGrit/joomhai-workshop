// หน้าแรกเวิร์กชอป (workshop.html): เปิดลิงก์ GitHub จากค่า data-repository ที่เดียว
// ไฟล์นี้ไม่มีข้อความบนหน้า ถ้อยคำทั้งหมดอยู่ใน workshop.html ส่วนนี้ใส่แค่ href แล้วเลิกซ่อน
// ค่าว่างหรือรูปแบบไม่ถูก = ไม่ทำอะไร ส่วน "ดูไฟล์ใน GitHub" และลิงก์ท้ายหน้าซ่อนอยู่แล้วใน HTML (ไม่มี JS ก็ซ่อน)
import { isPairName, PAIR_NAMES, pairSiteUrl } from "./pair-name.js";

// รับเฉพาะ https://github.com/<owner>/<repo> (มี / ท้ายได้หนึ่งตัว) คืน URL ที่ตัด / ท้ายแล้ว หรือ null
// owner: ตัวอักษร ตัวเลข ขีด ไม่ขึ้นต้นด้วยขีด ยาวไม่เกิน 39 · repo: ตัวอักษร ตัวเลข . _ - ไม่ใช่ "." หรือ ".."
const REPOSITORY_RE = /^https:\/\/github\.com\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9._-]{1,100})\/?$/;

export function repositoryUrl(value) {
  if (typeof value !== "string") return null;
  const match = value.trim().match(REPOSITORY_RE);
  if (!match || match[2] === "." || match[2] === "..") return null;
  return `https://github.com/${match[1]}/${match[2]}`;
}

// ลิงก์ของแถวหนึ่ง: ไฟล์ = blob/main/<file> โฟลเดอร์ (kind "directory") = tree/main/<folder> kind "repository" = ราก repo
export function fileLink(repository, file, kind) {
  if (kind === "repository") return repository;
  return `${repository}/${kind === "directory" ? "tree" : "blob"}/main/${file}`;
}

export function showRepositoryLinks(doc) {
  const files = doc.querySelector("#workshop-files");
  const repository = repositoryUrl(files?.dataset.repository);
  if (!repository) return false;
  for (const row of files.querySelectorAll("[data-file]")) {
    const link = row.querySelector("a");
    if (link) link.href = fileLink(repository, row.dataset.file, row.dataset.kind);
  }
  const footerLink = doc.querySelector("#workshop-repository");
  if (footerLink) {
    footerLink.href = repository;
    footerLink.hidden = false;
  }
  files.hidden = false;
  return true;
}

function setLink(link, url) {
  link.hidden = !url;
  if (url) link.href = url;
  else link.removeAttribute("href");
}

async function showPairPicker(doc) {
  const picker = doc.querySelector("#workshop-pair");
  const select = doc.querySelector("#workshop-pair-select");
  const branch = doc.querySelector("#workshop-pair-branch");
  const site = doc.querySelector("#workshop-pair-site");
  const repository = repositoryUrl(doc.querySelector("#workshop-files")?.dataset.repository);
  const hasNewRule = new URLSearchParams(location.search).get("rules") === "2";
  let template = null;

  function update() {
    const team = select.value;
    setLink(branch, repository && isPairName(team) ? `${repository}/tree/${team}` : null);
    const url = pairSiteUrl(template, team);
    setLink(site, url && hasNewRule ? `${url}?rules=2` : url);
  }

  select.append(...PAIR_NAMES.map((team) => new Option(team, team)));
  select.addEventListener("change", update);
  update();
  picker.hidden = !repository;
  try {
    const response = await fetch("/api/pair-config", { signal: AbortSignal.timeout(4000) });
    if (!response.ok) return;
    template = (await response.json()).pairUrlTemplate;
    if (pairSiteUrl(template, PAIR_NAMES[0])) picker.hidden = false;
    update();
  } catch {
    // Keep GitHub links available if site configuration is unavailable.
  }
}

if (typeof document !== "undefined") {
  showRepositoryLinks(document);
  showPairPicker(document);
}
