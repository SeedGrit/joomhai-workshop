// ข้อมูลตัวอย่าง (ชื่อเล่นสมมติทั้งหมด)

/** @type {import("./eligibility.js").Entry[]} */
export const sampleEntries = [
  { id: "P001", name: "มายด์", status: "active" },
  { id: "P002", name: "ภูมิ", status: "active" },
  { id: "P003", name: "บอส", status: "active" },
  { id: "P004", name: "เฟิร์น", status: "active" },
  { id: "P005", name: "ต้นกล้า", status: "active" },
  { id: "P006", name: "ไอซ์", status: "active" },
  { id: "P007", name: "เจมส์", status: "active" },
  { id: "P008", name: "แพรว", status: "withdrawn" },
  { id: "P009", name: "บอส", status: "active" },
  { id: "P010", name: "น้ำฝน", status: "active" },
  { id: "P011", name: "กันต์", status: "active" },
  { id: "P012", name: "ปราง", status: "active" },
];

/** @type {import("./eligibility.js").Round[]} */
export const sampleHistory = [
  { roundNo: 1, kind: "rehearsal", prize: "พวงกุญแจ", winnerId: "P006", winnerName: "ไอซ์" },
  { roundNo: 2, kind: "real", prize: "เสื้อยืด", winnerId: "P002", winnerName: "ภูมิ" },
  { roundNo: 3, kind: "real", prize: "หูฟังไร้สาย", winnerId: "P003", winnerName: "บอส" },
];
