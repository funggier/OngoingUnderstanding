# OngoingUnderstanding v0.4.0 — ChatGPT-First Topic Memory (5 ธันวาคม 2026)

## ขอบเขตที่เผยแพร่

เวอร์ชันนี้เพิ่มการจัดกลุ่มความเข้าใจตามหัวข้อหลัก เพื่อใช้งานกับ ChatGPT Projects และการสนทนาเรื่องอื่นที่ AI เห็นว่าสมควรบันทึกข้าม Session โดยยังรักษา `project_id` และประวัติ Revision ที่มีอยู่

- โครงสร้าง **Topic → Memory Records → Revisions**: แต่ละหัวข้อมีชื่อ, ID, วันเวลาเริ่มต้น/อัปเดต และรวมรายการความเข้าใจได้หลายเรื่อง
- มี MCP Tools ใหม่ `understanding_topics_list`, `understanding_topic_create`, `understanding_topic_assign` รวม 12 Tools
- เมื่อรู้ชื่อ ChatGPT Project จากบริบท สามารถใช้เป็นชื่อหัวข้อหลัก เช่น **P-Agent-Nori**; ถ้า ChatGPT ไม่เปิดเผยชื่อ Project ให้ใช้ชื่อหัวข้อที่ผู้ใช้ระบุหรือหัวข้อที่รู้แน่ชัด
- Skill สามารถสร้างหัวข้อใหม่เองเมื่อมีสาระสำคัญต่อเนื่อง โดยตรวจสอบไม่ให้ซ้ำกับหัวข้อที่มี และอัปเดตความเข้าใจเดิมเมื่อมีข้อมูลใหม่ตามสมควร; ไม่สัญญาว่า ChatGPT จะเรียกเครื่องมือได้ทุกข้อความ
- การย้าย Record เดิมเข้าหัวข้อหลัก **ไม่เปลี่ยน ID, Revision, hash, เวลาเดิม**, ลดความเสี่ยงเสีย Context สำหรับการทำงานข้าม Session
- มีไฟล์ดูข้อมูลภายใต้ `data/topics/<topic-id>/` ซึ่งอยู่ในโฟลเดอร์ Portable เดิม; SQLite ยังเป็นแหล่งข้อมูลหลัก
- `Reset-Data.bat` ไม่ใส่พารามิเตอร์จะแสดงรายชื่อหัวข้อ หมายเลข ชื่อ ID เวลาสร้าง/อัปเดต เลือกด้วยหมายเลขหรือชื่อ/ID แล้วตอบ `Y` หรือ `y` เพื่อยืนยันลบเฉพาะหัวข้อนั้น พร้อม Revision ภายใน
- ต้องระบุ `all` หากต้องการลบทุกหัวข้อ; `all --purge` เพิ่มการลบ Archive JSON เท่านั้น ไม่ลบ Credential, Settings หรือ Source Repository
- Reset ใช้ได้ทั้งขณะที่ Plugin กำลังทำงาน และตอน Stop โดยคงระบบ SQLite WAL และธุรกรรมแบบเดิม

## การย้ายข้อมูลของ Product เดิม

ฐานข้อมูล `data/understanding.sqlite` เดิมจะเพิ่มตารางหัวข้อและความสัมพันธ์โดย **ไม่ทิ้ง Revision** เมื่อรันเวอร์ชันใหม่ครั้งแรก รายการเดิมจะมีหัวข้อชั่วคราวตาม ID เดิม จากนั้นสามารถสร้างหัวข้อ `p-agent-nori` แล้วใช้ `understanding_topic_assign` ย้าย `nori` เข้า โดยคงประวัติทั้งหมดไว้

การเปลี่ยนชื่อหัวข้อไม่เปลี่ยนข้อมูลใน ChatGPT Project โดยตรง เนื่องจากชื่อ ChatGPT Project ไม่ใช่ข้อมูลที่ MCP รับได้เสมอไป

## คุณสมบัติ Release และข้อจำกัด

- License: MIT สำหรับ OngoingUnderstanding; Node.js, Tunnel Client และ Dependencies ตามสิทธิ์ต้นฉบับของแต่ละโครงการ
- Windows x64 portable; หนึ่งโปรเซสต่อโฟลเดอร์; Credential ที่เข้ารหัส DPAPI อาจผูกกับ Windows User/เครื่อง
- Release ZIP ไม่รวมข้อมูล `data/`, Secret, Credential, Runtime PID/logs หรือข้อมูลส่วนตัวจาก Product
- Source เทียบกับ Tag `v0.4.0`, ทดสอบด้วย Node 24 บน Windows 10; การย้าย Product จริงต้องสำรองข้อมูลและตรวจ MCP Health หลังรีสตาร์ท
