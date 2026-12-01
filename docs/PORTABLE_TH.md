# OngoingUnderstanding — Portable / Relocatable (Windows 10+)

## ขอบเขตที่รองรับ

- **หนึ่งโฟลเดอร์ = หนึ่ง Plugin ที่ทำงานได้พร้อมกันเพียงตัวเดียว**: ใช้ `runtime/start.lock` ชั่วคราวระหว่าง Start, `runtime/launcher.pid` สำหรับ Tunnel และตรวจฐานข้อมูลว่าไม่มี MCP Worker เดิมค้างอยู่
- **หลายโฟลเดอร์เปิดพร้อมกันได้**: แต่ละโฟลเดอร์มี `data/`, `runtime/`, `logs/`, `local-secrets/` และ `mcp-conf.yaml` ของตนเอง ไม่ใช้ระบบ Instance ID และไม่มีเมนูหลาย Instance ภายในโฟลเดอร์
- แต่ละโฟลเดอร์ที่เชื่อม Cloud พร้อมกันต้องกำหนด **Health Port และ Cloud Tunnel ID ไม่ซ้ำกัน** ผ่าน `Setup-Plugin.cmd`; Start ตรวจพอร์ตที่ใช้อยู่และ Tunnel ID ของสำเนาอื่นที่ตรวจพบก่อนเปิด Tunnel
- Stop/Restart/Backup อ้างอิงพาธและ PID ของโฟลเดอร์ปัจจุบัน ไม่สั่งหยุดสำเนาที่อยู่อีกโฟลเดอร์

## สิ่งที่ต้องอยู่ใน Portable Product

```text
OngoingUnderstanding/
  Start-Plugin.cmd, Stop-Plugin.cmd, Restart-Plugin.cmd, Status-Plugin.cmd
  Backup-Plugin.cmd, Start-MCP.cmd, *.bat
  plugin-mcp.mjs
  tunnel-client.exe
  bin/node/node.exe        # portable Node.js >=24
  node_modules/            # MCP SDK + Zod + dependencies
  src/, scripts/, docs/, skills/
  data/                    # SQLite memory + revisions, kept within folder
  local-secrets/           # Windows-DPAPI credential, machine/user-bound
  runtime/, logs/          # locally generated, safe to regenerate when stopped
```

ไฟล์ `bin/node/node.exe` และ `node_modules/` **ไม่เก็บใน Git Repository**; Product จริงบรรจุไว้แยกต่างหาก เพื่อให้ย้ายโฟลเดอร์ไปยังตำแหน่งอื่นบน Windows ที่เข้ากันได้โดยไม่ต้องติดตั้ง Node.js ทั่วเครื่อง เมื่อต้องเตรียม Product ใหม่บนเครื่องพัฒนา เรียก:

```powershell
& .\scripts\Prepare-Portable-Node.ps1 -RootPath 'T:\Space\Products\MCPTools\OngoingUnderstanding'
```

`Start-Plugin.ps1`, `Status-Plugin.ps1` และเครื่องมือ Local/Export/Import/Reset จะเลือก `bin/node/node.exe` ก่อน Node.js ใน PATH และหาก `node_modules` ครบจะไม่ต้องใช้ npm หรืออินเทอร์เน็ตในขั้นตอน Start ปกติ

## การย้ายและใช้งานสองโฟลเดอร์

1. หยุดโปรแกรมด้วย `Backup-Plugin.cmd` แล้วสำรอง ZIP; หรือใช้ `Stop-Plugin.cmd` ก่อนคัดลอกทั้งโฟลเดอร์
2. แตกไฟล์ลงที่ใหม่ จากนั้นเริ่มด้วย `Start-Plugin.cmd` และตรวจ `Status-Plugin.cmd`
3. ถ้าย้ายตำแหน่งภายในเครื่องและใช้บัญชี Windows เดิม ข้อมูล SQLite และ DPAPI เดิมมักใช้ต่อได้ แต่ Windows Scheduled Task Autostart ที่เคยติดตั้งต้องถอน/ติดตั้งใหม่ตามพาธใหม่
4. ถ้าคัดลอกเป็น **สำเนาที่จะเปิดพร้อมกัน** ให้ตั้ง Tunnel ID และ Health Port ใหม่ในโฟลเดอร์ที่คัดลอก อย่าให้สองสำเนาใช้ Tunnel ID เดียวกัน
5. ถ้าย้าย **ข้ามเครื่องหรือ Windows User** ต้องตั้งค่า Runtime API Key ใหม่ผ่าน `Setup-PluginCredential.cmd` หรือ `Setup-Plugin.cmd` เนื่องจาก Windows DPAPI ไม่ได้ย้ายข้ามบัญชี/เครื่องอัตโนมัติ
6. แต่ละโฟลเดอร์เก็บความจำแยกกัน หากต้องการรวม/ย้ายความเข้าใจระหว่างโฟลเดอร์ ให้ใช้ Export/Import แบบตรวจสอบ Revision แทนการเปิดไฟล์ SQLite เดียวกันจากหลายโฟลเดอร์

## ข้อจำกัดและการตรวจรับ

- **ไม่ได้รองรับ Multiple Instances ภายในโฟลเดอร์เดียว** ตามข้อกำหนด; ถ้าพบฐานข้อมูลถูก Process อื่นเปิดอยู่ Start จะปฏิเสธแทนเปิดซ้ำ
- รองรับ Node.js 24+ แบบพกพา แต่ยังขึ้นกับ Windows สำหรับ `tunnel-client.exe`, DPAPI/UAC และ Scheduled Tasks
- การเชื่อม ChatGPT Cloud ต้องเข้าถึงเครือข่ายและมี Tunnel ID/API Key ที่ถูกต้อง การย้ายโฟลเดอร์ไม่ได้ย้ายสิทธิ์บัญชี Cloud
- ไฟล์ `tunnel-client.exe` และ Node.js มีเงื่อนไขสิทธิ์แจกจ่ายของผู้ผลิต หากจะเผยแพร่ Portable Package สาธารณะต้องตรวจสิทธิ์และรวม License/Notices ที่กำหนด **การใช้งานส่วนตัวที่จัดสำเนาเองไม่ใช่การยืนยันสิทธิ์แจกจ่าย**
- ตรวจรับ: Start ซ้ำภายในโฟลเดอร์ต้องไม่เปิดตัวที่สอง; Stop/Restart ต้องจัดการเฉพาะโฟลเดอร์นั้น; สำเนาสองโฟลเดอร์ต้องไม่แชร์ Data/Logs; พอร์ต/Tunnel ID ชนต้องแจ้งชัดเจน; Local MCP ต้องเปิดจากพาธใหม่โดยใช้ Node ในโฟลเดอร์ได้
