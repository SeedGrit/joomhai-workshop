// หน้าแรกเวิร์กชอป (workshop.html): เปิดลิงก์ GitHub จากค่า data-repository ที่เดียว
// ไฟล์นี้ไม่มีข้อความบนหน้า ถ้อยคำทั้งหมดอยู่ใน workshop.html ส่วนนี้ใส่แค่ href แล้วเลิกซ่อน
// ค่าว่างหรือรูปแบบไม่ถูก = ไม่ทำอะไร ส่วน "ดูไฟล์ใน GitHub" และลิงก์ท้ายหน้าซ่อนอยู่แล้วใน HTML (ไม่มี JS ก็ซ่อน)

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

if (typeof document !== "undefined") showRepositoryLinks(document);
