# Deployment ไปยัง Product MCP (Windows)

Source: `T:\Space\Projects\ProjectsPlugin\OngoingUnderstanding`

Product: `T:\Space\Products\MCPTools\OngoingUnderstanding`

1. รัน `npm ci`, `npm test` จาก Source.
2. รัน `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Deploy-To-Product.ps1` เพื่อเตรียม source ใน Product และเปลี่ยน entrypoint `lconnect-mcp.mjs` ให้เรียก MCP ใหม่ **9 tools** (ไม่คัดลอกโฟลเดอร์ข้อมูล).
3. รีสตาร์ท Tunnel เดิมผ่าน `Restart-LConnect.cmd` ใน Product โดยใช้ DPAPI credential/connection เดิม. อาจทำให้ session ที่เชื่อมอยู่หลุดชั่วคราว; แนะนำตรวจด้วย LConnect อื่นหลังรีสตาร์ท.
4. ตรวจว่า MCP catalog ใหม่เป็น `understandings_list, understanding_read, understanding_save, revisions_list, revision_read, revisions_compare, revisions_search, understanding_export, understanding_import` ไม่ใช่ LConnect 154 tools. ตัวโปรแกรมภายในไม่เปิด shell/filesystem tools ให้ AI.
5. การใช้ใน ChatGPT ผ่านแอป OngoingUnderstanding เดิมควร refresh/reconnect discovery หากรายชื่อเครื่องมือยัง stale.

**อย่าคัดลอกหรืออัปโหลด** `local-secrets/`, `mcp-conf.yaml`, `data/`, `logs/`, `runtime/` หรือ API key ไป GitHub. รีสตาร์ทเครื่องมือหลัง deploy เฉพาะเมื่อพร้อมแล้ว.

Standalone local stdio: `node src/mcp.mjs`. หากต้องการเชื่อม ChatGPT Cloud จำเป็นต้องจัดการ Tunnel/credential ตาม Host ไม่ใช่แค่ติดตั้ง Skill.
