# OngoingUnderstanding v0.3.0 — บันทึกความเข้าใจแบบ Portable

## ไฮไลต์
- Plugin/MCP ทำงานเดี่ยวได้ โดยเก็บความเข้าใจที่ AI สังเคราะห์เป็น Revision ย้อนหลัง พร้อมค้นหาและเปรียบเทียบได้
- มี MCP Tools 9 ตัว รวม AI-initiated Export/Import พร้อมขั้นตอน Preview ก่อน Import
- `Reset-Data.bat` ตอบยืนยันเพียง `Y` หรือ `y`; ใช้ได้ทั้งขณะ MCP/Tunnel ทำงานอยู่และหลัง Stop
- **Reset Data ทุกโหมด รวมถึง `all --purge` ไม่ลบ Credential หรือ Connection Settings**; การล้าง Credential ต้องใช้ `Clear-PluginCredential.cmd` โดยเฉพาะ
- รองรับ Start/Stop/Restart/Status, Backup ZIP, Portable Node.js และหนึ่งโปรแกรมต่อโฟลเดอร์
- สามารถใช้จากหลายโฟลเดอร์พร้อมกันโดยแยก Database และกำหนด Health Port/Tunnel ID ไม่ซ้ำกัน

## รายการดาวน์โหลด
- `OngoingUnderstanding-Windows-x64-Portable-v0.3.0.zip` — แพ็กเกจ Portable สำหรับ Windows x64 รวม Node.js runtime, Dependencies และ Secure MCP Tunnel Client พร้อมคู่มือไทย
- GitHub Source Code (`Source code.zip`/`.tar.gz`) — ซอร์สโค้ดและคู่มือ ไม่รวม Runtime Binary

## วิธีเริ่มต้น
1. แตก Portable ZIP ลงโฟลเดอร์ที่ต้องการ
2. หากต้องการเชื่อม ChatGPT ใช้ `Setup-Plugin.cmd` กำหนด Tunnel ID, Organization ID, Runtime API Key และ Health Port ของตน
3. เปิด `Start-Plugin.cmd` และตรวจด้วย `Status-Plugin.cmd`
4. อ่านรายละเอียดใน `docs/USER_GUIDE_TH.md`

## เรื่องสำคัญเกี่ยวกับข้อมูลส่วนตัว
- Release ZIP นี้ **ไม่รวม** `data/`, `local-secrets/`, `runtime/`, `logs/`, `mcp-conf.yaml` หรือ Credential/Database ของเครื่องที่ใช้พัฒนา
- Reset ขณะทำงานเป็น SQLite Transaction และ MCP สามารถเริ่มบันทึกใหม่หลัง Reset ได้
- Backup ของผู้ใช้ที่สร้างจาก `Backup-Plugin.cmd` จะรวมข้อมูลส่วนตัวและ Credential ของผู้ใช้ จึงไม่ควรเผยแพร่
- Credential ที่เข้ารหัสด้วย Windows DPAPI ต้องตั้งใหม่เมื่อย้ายข้ามเครื่องหรือบัญชี Windows

## การตรวจสอบ
- ผ่าน Unit/Integration Tests 33/33 รวม Credential Preservation, live-MCP reset, Reset เฉพาะหัวข้อ, Reset all, purge และการยกเลิก
- ทดสอบกับ Product จริงโดยใช้ฐานข้อมูลชั่วคราวขณะ Tunnel ทำงาน: Reset เฉพาะหัวข้อและ `all --purge` ผ่านโดย PID Tunnel ไม่เปลี่ยน
- มีคู่มือภาษาไทยและไฟล์ Third-party Licenses ใน ZIP

โปรแกรมต้นทางใช้ MIT License; Runtime ของ Node.js และ Tunnel Client อยู่ภายใต้ License ของเจ้าของแต่ละโครงการ
