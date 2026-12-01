# คู่มือ OngoingUnderstanding (ภาษาไทย)

**OngoingUnderstanding** เป็น Plugin/MCP ที่ให้ AI วิเคราะห์ความเข้าใจเดิมกับข้อมูลใหม่ และบันทึกเป็นความเข้าใจล่าสุดพร้อม Revision ย้อนหลัง ใช้ได้ทั้งโปรเจกต์ การปรึกษา และการคุยทั่วไป; ตัว Plugin ไม่ได้อ่านทุกข้อความอัตโนมัติ AI ต้องเรียกเครื่องมือบันทึกเมื่อเห็นว่ามีความเข้าใจใหม่

## 1. เริ่มต้นใช้งาน
1. แตกไฟล์ ZIP จากหน้า GitHub Releases ลงโฟลเดอร์ที่ต้องการ ห้ามเปิดจากใน ZIP โดยตรง
2. ใน Portable Package ควรมี `bin/node/node.exe`, `node_modules/`, `src/`, `scripts/` และ `tunnel-client.exe`; ไม่ต้องติดตั้ง Node.js ทั่วเครื่อง
3. สำหรับเชื่อม ChatGPT ให้เปิด `Setup-Plugin.cmd` แล้วระบุ Tunnel ID, Organization ID, Runtime API Key และ Health Port ตามบัญชีที่มีสิทธิ์ของตน
4. เปิด `Start-Plugin.cmd` จากนั้นใช้ `Status-Plugin.cmd` ตรวจ Health/Ready และ MCP Tools 9 ตัว
5. เมื่อเชื่อม ChatGPT Connector/App แล้ว ลองให้ AI เรียก `understandings_list` หรืออ่านหัวข้อด้วย `understanding_read`

ถ้าต้องการใช้เฉพาะ Local MCP (stdio) ให้ MCP Host เรียก `Start-MCP.cmd` โดยไม่ต้องเปิด Cloud Tunnel

## 2. ความเข้าใจและการอ่านย้อนหลัง
AI อ่านความเข้าใจล่าสุด สังเคราะห์ข้อกำหนด การตัดสินใจ หลักฐาน และข้อสงสัยกับข้อมูลใหม่ แล้วบันทึกเป็น R1, R2, R3 ฯลฯ โดยเก็บประวัติก่อนหน้า ไม่ใช่การย่อแชตเพียงอย่างเดียว

MCP Tools มี 9 ตัว: `understandings_list`, `understanding_read`, `understanding_save`, `revisions_list`, `revision_read`, `revisions_compare`, `revisions_search`, `understanding_export`, `understanding_import`

## 3. คำสั่งโปรแกรม
| คำสั่ง | หน้าที่ |
| --- | --- |
| `Setup-Plugin.cmd` | ตั้ง Tunnel และ Credential |
| `Start-Plugin.cmd` | เริ่ม Plugin ของโฟลเดอร์นี้; ไม่เปิดซ้ำ |
| `Stop-Plugin.cmd` | หยุด Tunnel และ Process ลูกที่ตรวจสอบแล้ว |
| `Restart-Plugin.cmd` | หยุดและเปิดใหม่ |
| `Status-Plugin.cmd` | ตรวจ PID, Ready และ MCP 9 Tools |
| `Backup-Plugin.cmd` | หยุด → ตรวจ File Lock → ZIP โฟลเดอร์โปรแกรม (รวมข้อมูลส่วนตัว) |
| `Export-Data.bat` / `Import-Data.bat` | ส่งออก / นำเข้า JSON Archive |
| `Verify-Data.bat` | ตรวจสอบประวัติ Revision |
| `Reset-Data.bat` | รีเซ็ตความเข้าใจและ Revision **ไม่ลบ Credential** |
| `Setup-PluginCredential.cmd` | ตั้ง Runtime API Key ใหม่ |
| `Clear-PluginCredential.cmd` | ล้าง Credential โดยเฉพาะ (คำสั่งแยกจาก Reset Data) |

## 4. Reset Data ใช้ Y หรือ y
| คำสั่ง | ข้อมูลที่ลบ | ข้อมูลที่คงอยู่ |
| --- | --- | --- |
| `Reset-Data.bat` | ความเข้าใจและ Revision ทุกหัวข้อ | Credential, Connection Settings, Export/Import JSON, โปรแกรม |
| `Reset-Data.bat project-a` | ความเข้าใจและ Revision ของ `project-a` เท่านั้น | หัวข้ออื่น, Credential, Settings, JSON |
| `Reset-Data.bat all --purge` | ความเข้าใจทั้งหมดและ JSON ใน `data/exports`, `data/imports` | **Credential, Settings และโปรแกรม** |

คำสั่งจะแสดงขอบเขตการลบและพาธโฟลเดอร์ข้อมูล ให้ตอบ **`Y` หรือ `y` แล้ว Enter** เพื่อยืนยัน ตอบอย่างอื่นรวมถึง `yes` หรือกด Enter เปล่าจะยกเลิก โดยไม่แตะฐานข้อมูล

**Reset ใช้ได้ทั้งขณะ Plugin/MCP ยังทำงานอยู่และตอน Stop แล้ว**: ใช้ธุรกรรม SQLite เพื่อไม่ลบข้อมูลเพียงครึ่งเดียว ไม่บังคับ VACUUM/WAL checkpoint ระหว่างทำงาน ตัว AI อาจบันทึกความเข้าใจใหม่ภายหลัง Reset ได้ตามปกติ

**ยืนยัน:** Credential เก็บใน `local-secrets/` ไม่ใช่ฐานข้อมูล `data/understanding.sqlite` ดังนั้น Reset ทุกโหมดรวมถึง `--purge` จะไม่ลบ Credential หรือ Connection Settings หากต้องการลบคีย์จริงต้องใช้ `Clear-PluginCredential.cmd` แยกต่างหาก

## 5. Export / Import
- `Export-Data.bat all`: ส่งออกทุกหัวข้อและประวัติเป็น JSON ใน `data/exports/`
- `Export-Data.bat project-a`: ส่งออกหัวข้อเดียว
- `Import-Data.bat backup.json merge`: ดู Preview ก่อนนำเข้าหรือรวม Revision
- `Import-Data.bat backup.json replace`: ใช้เมื่อผู้ใช้ตั้งใจแทนข้อมูลและผ่านการตรวจสอบ/สำรอง
- สามารถขอ AI ให้ Export/Import ผ่าน MCP Tools ได้โดยตรง แต่การนำเข้าต้อง Preview ก่อนเสมอ **AI ไม่มี MCP Reset Tool**

## 6. Portable และหลายโฟลเดอร์
หนึ่งโฟลเดอร์เปิดได้เพียงหนึ่ง Plugin; แต่เปิดจากคนละโฟลเดอร์พร้อมกันได้โดยแยก `data/`, `runtime/`, `logs/`, `local-secrets/` และกำหนด Health Port / Tunnel ID ไม่ซ้ำกัน

หากย้ายโฟลเดอร์ใน Windows เครื่องและบัญชีเดิมสามารถนำข้อมูลไปด้วยได้ แต่ **Windows DPAPI Credential ผูกกับบัญชี/เครื่อง**: ย้ายข้ามเครื่องหรือ Windows User ต้องตั้ง Runtime API Key ใหม่ และติดตั้ง Autostart ใหม่ถ้าพาธเปลี่ยน

## 7. สำรองข้อมูลและปัญหาที่พบบ่อย
ใช้ `Backup-Plugin.cmd` เพื่อสำรองทั้งโฟลเดอร์พร้อมตรวจ SQLite/Log ไม่ถูกล็อก หลังสำรองเสร็จต้อง Start เอง

**ข้อควรระวัง:** ZIP สำรองที่สร้างจากเครื่องผู้ใช้จะมีฐานข้อมูลและ `local-secrets/` ซึ่งมีข้อมูลส่วนตัว ห้ามเผยแพร่; ส่วน ZIP ใน GitHub Releases เป็นชุดโปรแกรมสะอาดและไม่มี Credential ของผู้พัฒนา

- **Access is denied ขณะ Stop:** ตรวจสิทธิ์ Windows/UAC; โปรแกรมต้องยืนยันตัวตน Process ก่อนปิด
- **Health port in use:** เปลี่ยนพอร์ตใน `Setup-Plugin.cmd` โดยเฉพาะเมื่อรันสองโฟลเดอร์
- **Credential decrypt failed:** ตั้งใหม่ด้วย `Setup-PluginCredential.cmd`
- **7-Zip แจ้ง File locked:** ใช้ `Backup-Plugin.cmd` หรือให้ Stop สำเร็จก่อนคัดลอก
- **หลัง Reset มีความจำอีกครั้ง:** AI อาจบันทึกใหม่หลังการลบ

## 8. เอกสารและสิทธิ์
ดู [คู่มือคำสั่ง](PLUGIN_COMMANDS_TH.md), [Portable](PORTABLE_TH.md) และ [การ Deploy](DEPLOYMENT_TH.md) สำหรับรายละเอียดเพิ่มเติม

โค้ด OngoingUnderstanding ใช้ MIT; Node.js, Secure MCP Tunnel Client และ Dependencies ใช้สิทธิ์ของผู้เผยแพร่แต่ละราย ดู THIRD_PARTY_LICENSES ภายใน Portable ZIP ไม่มี API Key หรือการเชื่อมต่อที่พร้อมใช้งานให้ ต้องตั้งค่าด้วยตนเอง
