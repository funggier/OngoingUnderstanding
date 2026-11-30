# Deploy OngoingUnderstanding Source ไปยัง Product (Windows)

- Source: `T:\Space\Projects\ProjectsPlugin\OngoingUnderstanding`
- Product: `T:\Space\Products\MCPTools\OngoingUnderstanding`
- GitHub: `https://github.com/funggier/OngoingUnderstanding`

## ขั้นตอน deploy

1. จาก Source ตรวจ `npm ci`, `npm test`, `npm run check`, `node scripts/Probe-PluginMcp.mjs`.
2. หยุด Product จริงด้วย `T:\Space\Products\MCPTools\OngoingUnderstanding\Stop-Plugin.cmd` หรือ `Stop-Plugin.ps1`. **ห้ามเขียนทับไฟล์เมื่อ Tunnel ยังทำงาน**.
3. จาก Source รัน `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Deploy-To-Product.ps1`.
4. Deploy สำรองไฟล์ที่เปลี่ยนและไฟล์ Legacy ที่มีชื่อ LConnect ไว้ใน `Product\local-backups\plugin-migration-<timestamp>\`, ย้ายคำสั่งเก่าออกจากพื้นที่ราก และคัดลอก `plugin-mcp.mjs`, PowerShell/CMD ชื่อกลาง, Source Core และ Helper ที่จำเป็น
5. Deploy ติดตั้ง Dependencies ด้วย `npm ci`, ตรวจ Node EntryPoint และเรียก MCP Probe (ต้องได้ Tool Catalog 9 ตัว)
6. เริ่ม Product ด้วย `Start-Plugin.cmd -NonInteractive` (หากยังไม่ได้ Setup ให้ `Setup-Plugin.cmd` ก่อน)
7. ตรวจ `Status-Plugin.cmd` ว่า PID, healthz, readyz และ MCP Probe ผ่าน

ไม่ลบ `data\`, `local-secrets\`, `tunnel-client.exe`, `mcp-conf.yaml` หรือ Credential; Generated Profile จะถูกสร้างตาม Connection Settings เดิมตอน Start. Source Repository ไม่เก็บ Secrets/Runtime/Data.

**คำสั่งใหม่**: `Start-Plugin.cmd`, `Stop-Plugin.cmd`, `Restart-Plugin.cmd`, `Status-Plugin.cmd`, `Setup-Plugin.cmd`, `Refresh-Plugin.cmd`, `Install-Plugin.cmd` รวมทั้ง Credential/Autostart commands ตาม [คู่มือคำสั่ง](PLUGIN_COMMANDS_TH.md).

การเชื่อมกับ ChatGPT Cloud ต้องมี Tunnel ที่ลงทะเบียนและ Credential ที่ใช้ได้: `Status-Plugin` ตรวจ Protocol ผ่าน stdio จาก Product จริง ส่วน `/health/mcp` ของ Tunnel อาจรายงาน `not_observed` ก่อนมีการส่ง Tools Discovery จาก ChatGPT. เมื่อเชื่อมผ่าน ChatGPT แล้ว ควรเรียก `understandings_list` จาก Plugin เพื่อยืนยัน Remote End-to-End.

เมื่อย้ายโฟลเดอร์เครื่องเดียวกัน Source/Script ส่วนใหญ่ใช้พาธสัมพัทธ์; แต่ Autostart Task ผูกกับพาธตอนติดตั้งและควรถอน/ติดตั้งใหม่. เมื่อย้ายข้าม Windows User/เครื่อง DPAPI Credentials จะต้องตั้งค่าใหม่.

## Test Evidence

- Static PowerShell Parser กับ Scripts ที่จำเป็น
- `npm test`: Memory, MCP, guarded Import/Export, Reset แบบ fixture
- `scripts/Probe-PluginMcp.mjs`: ตรวจ MCP stdio 9 Tools จาก Product
- `Status-Plugin.cmd`: ตรวจ Tunnel ready พร้อม MCP Local Probe
- `Install/Status/Remove-PluginAutostart.cmd`: ตรวจ Scheduled Task แล้วถอนการทดสอบออก
- `Restart-Plugin.cmd`: Worker ต้องสร้าง `logs/restart-*.log` ที่มี `restart_complete`, ตัว Worker ต้องออก และ Tunnel ใหม่ต้อง ready

หากทดสอบเฉพาะ Source ห้ามตีความเป็นผลยืนยันจาก Product จนกว่าจะ Deploy และตรวจจริง
