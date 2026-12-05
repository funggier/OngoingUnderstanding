# OngoingUnderstanding — Plugin Commands (Windows)

โฟลเดอร์โปรแกรมจริง (Product): `T:\Space\Products\MCPTools\OngoingUnderstanding`

Source Repository: `T:\Space\Projects\ProjectsPlugin\OngoingUnderstanding`

OngoingUnderstanding เป็น MCP สำหรับความเข้าใจที่พัฒนาอย่างต่อเนื่อง โดยมี MCP tools **12 ตัว** เท่านั้น ไม่เปิด Shell หรือสิทธิ์จัดการไฟล์ทั่วไปแก่ AI. Runtime ใช้ Node.js 24+ และ tunnel-client.exe (เมื่อเชื่อม ChatGPT Cloud).

หนึ่งโฟลเดอร์เปิดได้เพียงหนึ่ง Tunnel เท่านั้น แต่สามารถเปิดจากคนละโฟลเดอร์พร้อมกันได้เมื่อใช้พอร์ต Health และ Tunnel ID ไม่ซ้ำกัน โดยมี `bin\node\node.exe` สำหรับ Portable Node 24+ ใน Product ดูรายละเอียด [PORTABLE_TH.md](PORTABLE_TH.md)

## การเริ่มต้นและการควบคุม

| คำสั่ง | หน้าที่ | หมายเหตุ |
| --- | --- | --- |
| `Setup-Plugin.cmd` | ตั้ง Tunnel ID, Organization ID, Health Port และ Runtime API key | ใช้ DPAPI เก็บ API key ใน `local-secrets\`; รันครั้งแรกหรือเมื่อแก้ค่าการเชื่อมต่อ |
| `Start-Plugin.cmd` | เริ่ม Tunnel และ MCP | ตรวจ dependency/credential สร้าง `mcp-conf.yaml` และยืนยัน PID ที่มีอยู่ด้วย Get-Process/CIM; หากยืนยันตัว Process ไม่ได้จะไม่เปิดซ้ำ |
| `Stop-Plugin.cmd` | หยุด Tunnel และ MCP Process ลูกทั้งหมดของ Plugin | ตรวจตัวตน PID/เวลาเริ่มและสิทธิ์หยุด Process ทุกตัวก่อนทำงาน; หากสิทธิ์ไม่พอจะขออนุมัติ UAC สำหรับ Stop อีกครั้ง ไม่หยุด Process อื่น |
| `Backup-Plugin.cmd` | หยุด Plugin → ตรวจไฟล์ → ZIP ทั้ง Product → ตรวจ ZIP | สร้าง ZIP ที่โฟลเดอร์ `OngoingUnderstanding-Backups` ระดับเดียวกับ Product; ปล่อย Plugin หยุดไว้จนกว่าจะ Start เอง |
| `Restart-Plugin.cmd` | สั่ง Worker หยุดและเริ่ม Tunnel ใหม่ | ตรวจสิทธิ์หยุด Tunnel ทั้งชุดก่อนสั่ง Worker; ขออนุมัติผ่าน UAC เมื่อจำเป็น จากนั้นตรวจ `logs\restart-*.log` สำหรับ `restart_complete` |
| `Status-Plugin.cmd` | ตรวจ PID, `/healthz`, `/readyz` และรายการ MCP 12 Tools | ตรวจตัวตน Process ผ่าน Get-Process/CIM และ MCP stdio probe จาก Product จริง; รายงาน `not_observed` ของ Tunnel แยกจาก Local Probe |
| `Refresh-Plugin.cmd` | ล้าง Runtime state/logs ที่สร้างอัตโนมัติ เมื่อ Tunnel หยุด | `-KeepLogs` เพื่อเก็บ Logs; ไม่ลบหน่วยความจำ/Settings |
| `Install-Plugin.cmd` | ติดตั้ง/ตรวจ Node dependencies และ tunnel-client | `-SkipTunnelClientDownload` ใช้ binary ที่ติดตั้งแล้ว |
| `Update-TunnelClient.cmd` | อัปเดต tunnel-client โดยใช้ GitHub Release | **หยุด Plugin ก่อน**, ต้องใช้เครือข่าย |

เมื่อดับเบิลคลิกไฟล์ `.cmd` ระบบจะหยุดแสดงผลให้กดปุ่มก่อนปิดหน้าต่าง ส่วนการใช้จาก Script/Terminal ที่ไม่ต้องหยุด ให้ตั้ง `OU_NO_PAUSE=1` ภายใน Process นั้น

ตัวอย่าง:

```powershell
$env:OU_NO_PAUSE = "1"
& .\Start-Plugin.cmd -NonInteractive
& .\Status-Plugin.cmd
Remove-Item Env:OU_NO_PAUSE
```

`Start-MCP.cmd` ใช้เปิด **stdio MCP โดยตรง** สำหรับ Local Host (ไม่เปิด Cloud Tunnel) จึงต่างจาก `Start-Plugin.cmd`.

## Credential และ Settings

| คำสั่ง | หน้าที่ |
| --- | --- |
| `Setup-PluginCredential.cmd` | เปลี่ยนหรือจัดเก็บ Runtime API key แบบ DPAPI |
| `Status-PluginCredential.cmd` | ตรวจการมีอยู่/ความสามารถถอดรหัส โดยไม่แสดงค่า Key |
| `Clear-PluginCredential.cmd` | ล้าง Key ที่บันทึก (มีการยืนยัน และต้องหยุด Tunnel ก่อน) |
| `Clear-PluginSettings.cmd` | ล้าง Credential หรือ Connection Settings ตามที่เลือก (ต้องหยุด Tunnel) |

ค่าที่เชื่อมต่อเดิมได้รับการรักษาไว้ใน `local-secrets\lconnect-settings.json` เพื่อ **รองรับการย้ายจาก LConnect** ชื่อภายในนี้ไม่ใช่ชื่อคำสั่งของ Plugin และไม่จำเป็นต้องเปลี่ยนโดยพลการ. ไฟล์ DPAPI ผูกกับ Windows User/เครื่อง; ถ้าย้ายไปอีกเครื่องให้ Setup Credential ใหม่

## Autostart

| คำสั่ง | หน้าที่ |
| --- | --- |
| `Install-PluginAutostart.cmd` | สร้าง Scheduled Task ชื่อ `OngoingUnderstanding Plugin Autostart` ของผู้ใช้ปัจจุบัน |
| `Status-PluginAutostart.cmd` | ตรวจสถานะ Task, สิทธิ์, Action และพาธ |
| `Remove-PluginAutostart.cmd` | ถอน Scheduled Task ที่เป็นของ Plugin |

Autostart ใช้ `Start-Plugin.ps1 -NonInteractive`; ไม่มีการติดตั้ง Task ให้อัตโนมัติ. ถ้าย้ายโฟลเดอร์ ให้ Remove + Install Autostart อีกครั้งเพราะ Task บันทึกพาธเดิม

## ความจำความเข้าใจ

`Reset-Data.bat`, `Export-Data.bat`, `Import-Data.bat`, `Verify-Data.bat` ทำงานกับ SQLite memory ของ Plugin; ไม่ลบ Source/Repository จริง. AI ยังเรียก `understanding_export` และ `understanding_import` ผ่าน MCP ได้ (Import ต้อง Preview ก่อนเสมอ)

- `Reset-Data.bat` (แสดงหัวข้อให้เลือกหมายเลข/ชื่อ/ID) หรือ `Reset-Data.bat <topic-id>` — **สั่งได้ทั้งขณะ Plugin/MCP ทำงานอยู่และหลัง Stop** แสดงขอบเขตและรายละเอียดก่อนลบ จากนั้นตอบแค่ `Y` หรือ `y` เพื่อยืนยัน; ตอบอย่างอื่นจะยกเลิกโดยไม่แตะฐานข้อมูล; Export files ยังอยู่
- `Reset-Data.bat all --purge` — สั่งได้ระหว่างทำงานหรือหลัง Stop เช่นกัน ล้างความจำทั้งหมดและ JSON archives ในพื้นที่ Plugin โดยต้องสั่ง `--purge` อย่างชัดเจน และยืนยันด้วย `Y` หรือ `y`
- `Export-Data.bat all` — ส่งออกทุกหัวข้อเป็นไฟล์ JSON Archive พร้อม Checksum (ไม่ใช่ไฟล์ ZIP)
- `Import-Data.bat backup.json merge` — นำเข้าโดย Preview และตรวจความสัมพันธ์ Revision
- `Verify-Data.bat` — ตรวจความถูกต้องของประวัติ Revision

Reset ใช้ **SQLite Transaction** สำหรับลบโครงการและประวัติ Revision ในครั้งเดียว ไม่สั่งปิด Tunnel/MCP ไม่บังคับตัด WAL หรือ VACUUM ระหว่างที่ยังมีการเชื่อมต่อ ระบบ MCP ที่เปิดอยู่จะอ่านข้อมูลใหม่ได้ทันที และสามารถบันทึกความเข้าใจชุดใหม่หลัง Reset ได้ หากมีงาน AI บันทึกต่อภายหลังอาจมีข้อมูลใหม่ปรากฏอีกครั้งตามปกติ

โหมด `--purge` ลบเฉพาะไฟล์ JSON ปกติใน `data/exports` และ `data/imports` เท่านั้น ตรวจและปฏิเสธโฟลเดอร์ที่เป็นลิงก์ก่อน Reset เพื่อไม่ให้ลบไฟล์ภายนอก ไม่แตะ Credential, Source, หรือโฟลเดอร์โปรเจกต์อื่น

## การแก้ไขการตรวจ Process และ Restart (2026-12-01)

- `Start-Plugin.ps1`, `Stop-Plugin.ps1` และ `Status-Plugin.ps1` ไม่ส่งพาธว่างจาก `Get-Process.Path` เข้า `[IO.Path]::GetFullPath()`; ใช้ `scripts/PluginProcessIdentity.ps1` ร่วมกัน
- หาก Windows ไม่คืนพาธ Process ให้ตรวจ `Win32_Process.ExecutablePath` ผ่าน CIM สำรอง หากยังยืนยัน PID ไม่ได้จะไม่หยุดหรือเปิด Tunnel ซ้ำ
- `Restart-PluginWorker.ps1` ตรวจความเป็นเจ้าของ PID ของ Tunnel ที่เปิดใหม่ก่อนยืนยัน `readyz`
- `Status-Plugin.cmd` ตรวจพอร์ตจริงจาก Listener ที่เป็นของ PID และแสดงคำเตือนเมื่อ Settings กับ Runtime Port ไม่ตรงกัน โดยไม่เปลี่ยน Settings เอง
- Product จริงผ่าน: Stop PID 9572 → Start PID 7436 (18051) → Restart PID 7436 เป็น 10872, มี `restart_complete`, Worker สิ้นสุด, `healthz`/`readyz` ผ่าน และ MCP 12 Tools ครบ
- Unit/integration tests 18/18 ผ่าน และตรวจ PowerShell Syntax ของไฟล์ที่ปรับปรุงครบ

## การแก้ Stop-Process: Access is denied (2026-12-01)

บางกรณี Windows อนุญาต `PROCESS_TERMINATE` แต่คำสั่ง PowerShell `Stop-Process` ยังแจ้ง Access is denied เพราะสิทธิ์ที่ขอในขั้นตอนเปิด Process แตกต่างจากที่ตรวจล่วงหน้า

- `Stop-Plugin.ps1` ใช้ `Invoke-PluginTerminateVerifiedProcess` ซึ่งเรียก Windows `OpenProcess(PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION)` และ `TerminateProcess` โดยตรง แทน `Stop-Process`
- ตรวจชื่อไฟล์ Executable และเวลาเริ่มทำงาน **บน Process Handle เดียวกับที่จะหยุด** เพื่อป้องกันปิด PID ที่ถูกนำไปใช้ซ้ำ
- ตรวจสิทธิ์ด้วย Access Mask เดียวกับการหยุดจริง ก่อนลงมือกับ Process Tree และยังขอ UAC เมื่อสิทธิ์ไม่เพียงพอ
- หาก Windows ยังปฏิเสธ หรือพบพาธ/เวลาไม่ตรง จะหยุดขั้นตอนและไม่รายงานว่าไฟล์ ZIP พร้อม โดยไม่ใช้การ Kill ที่ไม่มีการตรวจสอบ
- ตรวจด้วย Process ทดสอบจริง (พาธผิด/เวลาเริ่มผิดต้องไม่หยุด Process, ข้อมูลถูกต้องจึงหยุดได้) พร้อม Automated Tests

## กรณี Windows แสดง Access is denied ขณะ Stop/Restart

แม้เป็นบัญชี Windows เดียวกัน แต่ Tunnel อาจถูกเริ่มด้วยสิทธิ์ Administrator ในขณะที่หน้าต่าง `.cmd` เปิดด้วยสิทธิ์ปกติ ทำให้ `Stop-Process` แจ้ง `Access is denied`

- `Stop-Plugin.cmd` ตรวจสิทธิ์การหยุด **ทุก PID ที่ยืนยันว่าเป็นของ Plugin** ก่อนปิดตัวแรก ไม่ปล่อยให้หยุดเพียงบางตัว
- ถ้าสิทธิ์ไม่เพียงพอ จะเปิดหน้าต่างขออนุญาต **Windows UAC** ด้วย `Run as administrator` และเรียก Stop อีกครั้ง (เฉพาะเมื่อผู้ใช้ยอมรับ) จากนั้นตรวจว่า PID และ File Lock หมดจริง
- `Restart-Plugin.cmd` ตรวจสิทธิ์ก่อนเปิด Worker และขอ UAC ด้วยเมื่อจำเป็น การปฏิเสธ UAC จะทำให้คำสั่งล้มเหลวโดยไม่ถือว่าหยุดสำเร็จ
- `Backup-Plugin.cmd` ใช้ Stop เดียวกัน จึงขอ UAC ผ่านขั้นตอน Stop เมื่อจำเป็น และไม่สร้าง ZIP หาก Stop ไม่ผ่าน
- หาก Windows ยังปฏิเสธสิทธิ์แม้อยู่ใน Administrator Session ระบบจะแจ้งข้อผิดพลาดและไม่ใช้วิธีปิด Process ระบบแบบไม่ตรวจสอบ
- การใช้ UAC กับบัญชี Administrator คนละบัญชีอาจทำให้การเปิด Plugin กลับด้วย DPAPI Credential ของบัญชีเดิมไม่สำเร็จ กรณีนี้ต้องกลับมาใช้บัญชีเจ้าของการเชื่อมต่อหรือกำหนด Credential อีกครั้ง

## การแก้ไข ZIP ไม่ได้หลัง Stop

- สาเหตุ: การปิดเฉพาะ `tunnel-client.exe` อาจทิ้ง Process ลูก เช่น `node.exe plugin-mcp.mjs` และ `codex.exe app-server` ทำให้ SQLite `.sqlite-wal`, `.sqlite-shm` หรือ Log ยังถูกล็อก
- `Stop-Plugin.cmd` จึงยืนยันตัวตน Tunnel ก่อน แล้วตรวจรายชื่อ Process ลูกพร้อม **เวลาเริ่มทำงาน** ของแต่ละตัว เพื่อป้องกันการใช้ Parent PID เก่ามาเชื่อมโยงกับ Process ระบบคนละชุด
- ปิดเฉพาะ Tunnel และ Descendant ที่ตรวจสอบแล้ว **ไม่ใช้ `taskkill /T /F` แบบไม่กรอง** เนื่องจาก Windows มี Parent PID เก่าและอาจมี PID ถูกใช้ซ้ำ
- หลัง Stop ตรวจไฟล์ใน `data\` และ `logs\` ว่าปลดล็อกแล้วทุกไฟล์ หากยังล็อกอยู่จะ **ไม่รายงานสำเร็จ**
- ไม่ลบฐานข้อมูลหรือ SQLite WAL/SHM โดยตรง ข้อมูลบันทึกเดิมยังอยู่ การหยุดมีการบังคับปิด Process ลูก จึงควรหลีกเลี่ยงสั่ง Stop ระหว่างการบันทึกข้อมูลสำคัญที่กำลังดำเนินอยู่
- วิธีสำรองที่แนะนำ: ใช้ `Backup-Plugin.cmd` เพื่อสั่งหยุด ตรวจ File Lock และสร้าง ZIP ในขั้นตอนเดียว แล้วจึงใช้ `Start-Plugin.cmd` เมื่อจะกลับมาทำงาน
- หาก ZIP ด้วย 7-Zip เอง: รัน `Stop-Plugin.cmd` ให้ขึ้น `Data/log files are ready for ZIP` แล้วค่อย ZIP **อย่ากด Start ก่อน ZIP เสร็จ**
- ทดลองจาก Product จริงแล้ว: Stop PID 4600 + ลูกอีก 3 ตัว ตรวจ Data/Logs 43 ไฟล์ไม่มี File Lock และ ZIP Product สำเร็จ 4,044 รายการ รวม SQLite + Logs
- **ความปลอดภัยในการสำรอง:** ZIP โฟลเดอร์ Product ทั้งหมดมี `local-secrets\` และไฟล์เชื่อมต่อ ห้ามเผยแพร่ ZIP แบบสาธารณะ เมื่อย้ายข้ามเครื่อง/Windows User ต้องตั้ง Credential DPAPI ใหม่

## การตรวจสอบจริงและสถานะ

การทดสอบ Product ปัจจุบันได้ใช้ `Start-Plugin.cmd`, `Stop-Plugin.cmd`, `Restart-Plugin.cmd`, `Status-Plugin.cmd`, `Refresh-Plugin.cmd -KeepLogs`, `Install-Plugin.cmd -SkipTunnelClientDownload`, `Status-PluginCredential.cmd`, `Install/Status/Remove-PluginAutostart.cmd` โดยมีผลลัพธ์ตามที่ระบบรายงาน. ส่วน Clear/Reset ไม่ล้างข้อมูลจริงระหว่างทดสอบ และทดสอบการยืนยัน/ขอบเขตการลบด้วยฐานข้อมูลตัวอย่าง

`Status-Plugin.cmd` จะแสดง `PASS` ได้เมื่อ Tunnel ready และ MCP Probe (12 Tools) ผ่าน ถึงแม้ส่วน Telemetry `/health/mcp` ของ Tunnel ยังเป็น `not_observed`; การตรวจ ChatGPT end-to-end ต้องใช้เครื่องมือ Plugin จากแชทจริงเพิ่มเติม

## Source → Product

เมื่อปรับโค้ด ให้หยุด Product ก่อน แล้ว Deploy:

```powershell
$env:OU_NO_PAUSE = '1'
& 'T:\Space\Products\MCPTools\OngoingUnderstanding\Stop-Plugin.cmd'
& 'T:\Space\Projects\ProjectsPlugin\OngoingUnderstanding\scripts\Deploy-To-Product.ps1'
& 'T:\Space\Products\MCPTools\OngoingUnderstanding\Start-Plugin.cmd' -NonInteractive
& 'T:\Space\Products\MCPTools\OngoingUnderstanding\Status-Plugin.cmd'
Remove-Item Env:OU_NO_PAUSE
```

Deploy จะสำรองสคริปต์เก่าไว้ที่ `local-backups\plugin-migration-...`, ย้ายไฟล์ชื่อ `*-LConnect.*` ออกจากโฟลเดอร์ราก และไม่แตะ `data\`, `local-secrets\`, `mcp-conf.yaml`, หรือ `tunnel-client.exe`. ไฟล์ Source ใช้ Relative Paths เหมาะกับการย้ายโฟลเดอร์ แต่การผูก Cloud Tunnel/DPAPI/Autostart กับเครื่องต้องตั้งค่าใหม่เมื่อย้ายเครื่อง

## จัดหัวข้อหลักสำหรับ ChatGPT Project หรือเรื่องที่สร้างเอง (v0.4.0)

`Reset-Data.bat` จะแสดงเมนูหัวข้อหลักพร้อมหมายเลข ID ชื่อหัวข้อ วันเวลาสร้างและแก้ไขครั้งล่าสุด ไม่ได้ลบทั้งหมดทันทีอีกต่อไป เลือกด้วยหมายเลข/ชื่อ/ID แล้วตอบ `Y` หรือ `y` เท่านั้นเพื่อยืนยัน ลบเฉพาะหัวข้อที่เลือกกับทุก Revision ของหัวข้อนั้น โดยยังไม่ลบ Credential, Settings, ข้อมูลหัวข้ออื่นหรือ Source Repository

เมื่อต้องการลบทั้งหมดให้ใช้ `Reset-Data.bat all` และถ้าต้องการลบไฟล์ Archive ด้วยจึงใช้ `Reset-Data.bat all --purge` ซึ่งเป็นการดำเนินการที่ต้องตั้งใจระบุเอง

ChatGPT ใช้ `understanding_topics_list`, `understanding_topic_create`, `understanding_topic_assign` เพิ่มเติมจาก 9 MCP Tools เดิม โดยสามารถสร้างหัวข้อใหม่เองสำหรับเรื่องที่สมควรจำ และอัปเดตความเข้าใจล่าสุดตามหัวข้อนั้นได้หาก MCP ทำงานและ AI เรียกบันทึก