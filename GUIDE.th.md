<h1 align="center">
  <img src="https://raw.githubusercontent.com/dutsadeesuksabai/Rouga/main/assets/Rouga-Angular.svg" alt="Rouga" width="300">
</h1>

Rouga ช่วยให้แอป Node.js เรียกฐานข้อมูลหลายตัวผ่านชื่อที่กำหนดไว้ใน `env.rouga` ได้พร้อมกัน ชื่อเดียวกันใช้ pool หรือ client เดิมซ้ำ ส่วนต่างชื่อจะแยกกัน แม้ใช้ไดรเวอร์ชนิดเดียวกัน

[คู่มือภาษาอังกฤษและตารางไดรเวอร์](README.md#driver-reference) · [ตัวอย่าง env.rouga](env.rouga.example) · [ไอคอน](assets/Rouga-R.svg) · [สัญญาอนุญาต MIT](LICENSE)

## ลองใช้ในเครื่อง

ใช้ Node.js สาย 22 ตั้งแต่ 22.16 ขึ้นไป หรือ Node.js 24 ขึ้นไป ตัวหลักเขียนด้วย TypeScript และแจกเป็น JavaScript พร้อมไฟล์ชนิดข้อมูล ทั้ง `import` และ `require` ใช้ได้ทันที

ในโฟลเดอร์ซอร์สโค้ด รันคำสั่งต่อไปนี้เพื่อทดลองกับ SQLite สองฐานในหน่วยความจำ แล้วสร้างไฟล์สำหรับติดตั้งในแอปอื่น

```sh
npm ci
npm run demo
npm pack
```

ในแอปที่ต้องการใช้งาน ให้ติดตั้งจาก npm และเพิ่มเฉพาะไดรเวอร์ที่แอปใช้ ตัวอย่างนี้ใช้ SQL Server, MySQL และ PostgreSQL

```sh
npm install rouga
npm install mssql mysql2 pg
```

ถ้าต้องการทดลองโดยไม่มีเซิร์ฟเวอร์ ให้คัดลอก `node_modules/rouga/env.rouga.example` เป็น `env.rouga` ในโฟลเดอร์ที่ใช้รันแอป ค่าเริ่มต้นคือ SQLite สองฐาน จึงไม่ต้องติดตั้งไดรเวอร์เพิ่ม จากนั้นลองสร้าง `app.mjs`

```js
import rouga from 'rouga'

try {
  const db = rouga('DTBSQL1 ')
  await db.sql('CREATE TABLE Test (id INTEGER, label TEXT)')
  await db.sql('INSERT INTO Test VALUES (?, ?)', [1, 'กาแฟ'])
  const data = await db.sql('SELECT * FROM Test WHERE id = ?', [1])
  console.log(data)

  const connection = await db.connect
  console.log(connection.prepare('SELECT count(*) AS n FROM Test').get())
} finally {
  await rouga.closeAll()
}
```

รันด้วย `node app.mjs` ข้อมูลใน `:memory:` จะหายเมื่อปิดฐาน หากต้องการเก็บลงไฟล์ ใช้ `ROUGA_DTBSQL1__URL=sqlite:./app.db` และสร้างตารางด้วย `CREATE TABLE IF NOT EXISTS`

## ตั้งค่าใช้งานจริง

ชื่อคีย์ใช้รูปแบบ `ROUGA_<ชื่อ>__<ฟิลด์>` ขีดล่างสองตัวคั่นชื่อกับฟิลด์ เลือกกรอกเฉพาะฟิลด์ที่ไดรเวอร์ต้องใช้ หรือใส่ URL เส้นเดียว ตัวอย่างต่อไปนี้ใช้แทนค่าเดโมเดิมได้

```dotenv
# ส่งรหัสผ่านผ่านตัวแปร ROUGA_DTBSQL1__PASSWORD ของระบบ
ROUGA_DTBSQL1__DRIVER=mssql
ROUGA_DTBSQL1__HOST=sql.example.com
ROUGA_DTBSQL1__PORT=1433
ROUGA_DTBSQL1__USERNAME=app_reader
ROUGA_DTBSQL1__DATABASE=Warehouse
ROUGA_DTBSQL1__OPTIONS='{"pool":{"max":5},"options":{"encrypt":true}}'

ROUGA_SALES__URL="mysql://reader:REPLACE_ME@mysql.example.com:3306/sales"
ROUGA_SALES__OPTIONS='{"connectionLimit":5}'

ROUGA_REPORTS__URL="postgresql://reader:REPLACE_ME@pg.example.com:5432/reports"
ROUGA_REPORTS__OPTIONS='{"max":4,"ssl":true}'
```

```js
import rouga from 'rouga'

const id = 42
const [stock, orders, reports] = await Promise.all([
  rouga('DTBSQL1').sql('SELECT * FROM Test WHERE id = @id', { id }),
  rouga('SALES').sql('SELECT * FROM orders WHERE id = ?', [id]),
  rouga('REPORTS').sql('SELECT * FROM reports WHERE id = $1', [id]),
])

const pool = await rouga('DTBSQL1').connect
const result = await pool.request().input('id', id).query('SELECT * FROM Test WHERE id = @id')
```

- `rouga('DTBSQL1 ')` กับ `rouga('dtbsql1')` ได้ตัวเชื่อมต่อเดียวกัน ชื่อใช้ตัวอักษรอังกฤษ ตัวเลข และ `_` คั่นคำได้
- ใช้ `await` กับทั้ง `.sql(...)` และ `.connect` โดย `connect` เป็น property ที่คืน Promise เมื่อรอเสร็จจะได้ pool หรือ client ของไดรเวอร์โดยตรง ไดรเวอร์บางตัวเริ่มต่อเครือข่ายเมื่อส่งคำสั่งแรก
- รูปแบบพารามิเตอร์ขึ้นกับแต่ละฐาน ส่งค่าแยกจาก SQL เสมอ และจำกัดสิทธิ์การเลือกชื่อฐาน ชื่อตาราง และชื่อคอลัมน์ในโค้ดแอป
- `SELECT` คืนแถวข้อมูล ผลของคำสั่งเขียนขึ้นอยู่กับไดรเวอร์ ใช้ `.transaction()` เมื่อต้องการให้คำสั่งทั้งชุดอยู่บน connection เดียวกัน
- SQLite ใช้ `node:sqlite` แบบ synchronous จึงอาจบล็อก event loop เมื่อรันงานใหญ่ ใช้ SQL หนึ่งคำสั่งต่อครั้ง หรือใช้ `exec` ของ client กับสคริปต์ที่เชื่อถือได้

## Transaction และการจำกัดงานพร้อมกัน

ใช้ `.transaction()` กับ PostgreSQL, Neon, MySQL, MariaDB, SQL Server และ SQLite ได้ ตัวอย่าง PostgreSQL นี้สมมติว่า `stock.sku` ไม่ซ้ำกันและผู้ใช้มีสิทธิ์เขียน หากบันทึกการจองไม่สำเร็จ สต็อกจะกลับมาเท่าเดิม

```js
import rouga from 'rouga'

export function reserve(sku) {
  return rouga('CRM').transaction(async tx => {
    const [item] = await tx.sql(
      'UPDATE stock SET units = units - 1 WHERE sku = $1 AND units > 0 RETURNING units',
      [sku]
    )
    if (!item) throw new Error('Out of stock')
    await tx.sql('INSERT INTO reservations (sku) VALUES ($1)', [sku])
    return item.units
  })
}
```

ส่งทุกคำสั่งผ่าน `tx.sql()` ภายใน callback เท่านั้น Rouga ทำตามลำดับและคืนค่าหลัง commit หากโยนข้อผิดพลาดหรือคำสั่งล้มเหลวจะ rollback ทั้งชุด แม้จะดักข้อผิดพลาดของคำสั่งไว้แล้วก็ตาม แต่ละฐานมี transaction ของตัวเอง ควรใช้ตารางที่รองรับ transaction เช่น InnoDB หลีกเลี่ยงคำสั่งที่ commit อัตโนมัติ และตรวจผลก่อนลองใหม่หาก commit ล้มเหลว

เพิ่มค่านี้ใน `env.rouga` เพื่อให้ CRM ทำพร้อมกันได้สองงาน ส่วน BILLING ทำได้สี่งาน

```dotenv
ROUGA_CRM__MAX_CONCURRENCY=2
ROUGA_CRM__MAX_QUEUE=20
ROUGA_CRM__QUEUE_TIMEOUT_MS=500
ROUGA_BILLING__MAX_CONCURRENCY=4
```

ใช้ `createRouga({ maxConcurrency: 4 })` เพื่อตั้งค่าเริ่มต้นแยกต่อชื่อ และกำหนด `maxConcurrency` ในแต่ละ connection เพื่อเปลี่ยนค่านั้นได้ ต้องเป็นจำนวนเต็มบวก หากไม่กำหนดจะไม่จำกัด ยกเว้น SQLite ในตัวซึ่งทำงานทีละงานต่อชื่อเสมอ

`.sql()` หนึ่งครั้ง, `.transaction()` ทั้งชุด หรือ `.withClient()` หนึ่ง callback นับเป็นหนึ่งงาน งานที่เกินจะรอตามลำดับ ตั้งขนาด pool ที่ไดรเวอร์แยกต่างหาก การใช้ `.connect` โดยตรงจะข้ามคิวและ Rouga จะไม่รองานนั้นตอนปิด

ตัวอย่างนี้ให้ CRM รอในคิวได้อีก 20 งาน หากคิวเต็ม งานถัดไปจะได้รับ `ERR_ROUGA_QUEUE_FULL` ทันที หากรอครบ 500 มิลลิวินาที จะได้รับ `ERR_ROUGA_QUEUE_TIMEOUT` ทั้งสองกรณี Rouga จะนำงานออกโดยไม่ส่ง SQL ให้ไดรเวอร์ งานและ transaction ที่เริ่มไปแล้วจะทำต่อจนจบ

ตั้งในโค้ดได้ด้วย `createRouga({ maxConcurrency: 2, maxQueue: 20, queueTimeoutMs: 500 })` หรือระบุแยกต่อชื่อ หากไม่ตั้งจะไม่จำกัดคิวหรือเวลารอ ใช้ `maxQueue: 0` เพื่อปฏิเสธทันทีเมื่อไม่มีช่องว่าง และตั้ง `queueTimeoutMs` ได้ตั้งแต่ 1 ถึง 2,147,483,647 มิลลิวินาที ค่านี้ใช้กับเวลารอคิวของ Rouga เท่านั้น

## เลือกฐานข้อมูลตามลูกค้าและแยกงานอ่านเขียนใน 1.0

ตรวจเวอร์ชันที่ติดตั้งด้วย `npm ls rouga` ตัวอย่างนี้ใช้ `pg` กับ PostgreSQL สามปลายทาง ให้ส่ง URL ที่มีข้อมูลเข้าสู่ระบบผ่านตัวแปรสภาพแวดล้อม และกำหนดฐานสำรองเฉพาะเมื่อระบบรองรับการเขียนที่ปลายทางนั้นอย่างปลอดภัย

```dotenv
ROUGA_MAIN__URL=postgresql://primary.example.com/customers
ROUGA_MAIN__CIRCUIT='{"failureThreshold":3,"resetTimeoutMs":30000}'
ROUGA_BACKUP__URL=postgresql://standby.example.com/customers
ROUGA_REPLICA__URL=postgresql://reader.example.com/customers
ROUGA_CRM__PRIMARY=MAIN
ROUGA_CRM__FAILOVER=BACKUP
ROUGA_CRM__READ_REPLICAS=REPLICA
ROUGA_CRM__PROBE_TIMEOUT_MS=1000
ROUGA_CRM__TENANTS=company_001,company_002
```

```js
import rouga from 'rouga'

try {
  const crm = rouga.tenant('company_001')
  const rows = await crm.read('SELECT name FROM customers WHERE id = $1', [42])
  console.log(rows, await crm.health(), rouga('MAIN').stats())
} finally {
  await rouga.closeAll()
}
```

- ตรวจสิทธิ์ลูกค้าในแอปก่อนเรียก `.tenant(id)` ชื่อต้องตรงทุกตัวอักษร หากไม่พบจะได้ `ERR_ROUGA_TENANT` การใช้ฐานเดียวกันหลายรายยังต้องแยกสิทธิ์เข้าถึงข้อมูลในแอปหรือฐานข้อมูล
- `.read()` สลับระหว่างฐานอ่านที่พร้อม หากไม่มีจะใช้เส้นทางเขียน เลือกใช้เฉพาะเมื่อยอมรับข้อมูลล่าช้าได้ ส่วน `.sql()`, `.write()` และ `.transaction()` ใช้ฝั่งเขียนเสมอ
- เมื่อตั้ง `FAILOVER` ระบบจะตรวจความพร้อมก่อนส่งงาน ไม่มีการส่งคำสั่งหรือเรียก callback ซ้ำ หากฐานหลักงานเต็มจะรอคิวตามค่าที่ตั้งไว้ ระบบของคุณยังต้องจัดการการทำสำเนาและเลือกฐานหลักที่เขียนได้
- `await rouga.health()` ตรวจทุกชื่อพร้อมกัน ระยะรอปกติ 5 วินาที การหมดเวลาไม่ยกเลิกงานของไดรเวอร์ ส่วน `rouga.stats()` แสดงจำนวนงานและคิวโดยไม่เปิดการเชื่อมต่อ
- ตัวอย่างนี้พักการส่งงานไปยัง MAIN เมื่อการเชื่อมต่อล้มเหลวครบ 3 ครั้งตามเกณฑ์ แล้วลองอีก 1 งานเมื่อครบ 30 วินาที ปิดเฉพาะเส้นทางด้วย `crm.close()` หรือปิดพูลทั้งหมดด้วย `rouga.closeAll()`
- แอปที่ใช้ OpenTelemetry ส่ง tracer เข้า `createRouga({ tracer })` ได้โดยตรง Rouga ไม่บันทึก SQL ค่าพารามิเตอร์ หรือรหัสลูกค้าลงใน span

ดู[คู่มือการเลือกเส้นทาง](https://rouga.app/th/operations/) และ[ขอบเขตความเข้ากันได้ของ 1.x](CHANGELOG.md)

## ตั้งค่าผ่านโค้ด

```ts
import { createRouga } from 'rouga'
import type { DatabaseSync } from 'node:sqlite'

const db = createRouga({
  connections: {
    local: { driver: 'sqlite', database: ':memory:' },
    warehouse: { driver: 'pg', host: 'pg.example.com', options: { max: 5 } },
    cache: 'rediss://cache.example.com:6379/0',
  },
})

const rows = await db('local').sql<{ id: number }[]>('SELECT ? AS id', [42])
const client = await db<DatabaseSync>('local').connect
await db.closeAll()
```

การระบุชนิดผลลัพธ์ช่วย TypeScript ตรวจโค้ดของแอป ผู้เรียกยังต้องตรวจรูปแบบข้อมูลที่ฐานส่งกลับ หากใช้ CommonJS ให้ใช้ `const rouga = require('rouga')` แล้วเรียกคำสั่งภายในฟังก์ชัน `async`

| วิธีตั้งค่า | การทำงาน |
| --- | --- |
| `import rouga from 'rouga'` | อ่าน `env.rouga` จากโฟลเดอร์ที่รันโปรแกรม โดยค่าจาก `process.env` ทับทีละฟิลด์ |
| `createRouga({ file: './private.env', env: {} })` | อ่านเฉพาะไฟล์ที่ระบุ |
| `createRouga({ file: false })` | อ่านจากตัวแปรระบบเท่านั้น |
| `createRouga({ connections })` | ใช้ค่าจากโค้ดเท่านั้น หากระบุไฟล์หรือ `env` ร่วมด้วย ค่าใน `connections` จะแทนที่ทั้งรายการที่ชื่อซ้ำ |
| `rouga.names()` | ดูรายชื่อโดยยังไม่เปิดการเชื่อมต่อ |
| `await rouga('SALES').close()` | รองานที่กำลังทำและงานในคิวแล้วปิดเฉพาะชื่อนี้ เมื่อใช้ใหม่จะเปิดให้อีกครั้ง |
| `await rouga.closeAll()` | ปิดทุกชื่อในชุดนี้ ควรเรียกตอนปิดแอปหลังงานผ่าน client ตรงเสร็จแล้ว |

Rouga อ่านค่าเมื่อใช้ครั้งแรก หากเปลี่ยนรหัสผ่านให้สร้างชุดใหม่หรือเริ่มโปรเซสใหม่ ค่า `OPTIONS` ในไฟล์ใช้ JSON และถูกแทนทั้งก้อนเมื่อมีค่าจากระบบ หากต้องส่งฟังก์ชันหรือใบรับรองแบบ Buffer ให้ใช้ `options` ในโค้ด

## เรียกหลายฐานพร้อมกัน

เลือกชื่อที่กำหนดไว้สำหรับแต่ละคำสั่ง เช่น `db('EU')` และ `db('US')` จะใช้คนละ pool แม้อยู่บนเซิร์ฟเวอร์เดียวกัน หลีกเลี่ยงการเปลี่ยนฐานด้วย `USE` บน pool ที่หลายคำขอใช้ร่วมกัน และสร้างพารามิเตอร์ชุดใหม่ให้แต่ละคำสั่ง

ตั้งแต่ 0.3.1 `.sql()` คัดลอกอาร์เรย์หรือออบเจ็กต์พารามิเตอร์ชั้นแรกทันทีที่เรียก และ Rouga คัดลอก `options` ชั้นแรกตอนอ่านค่าครั้งแรก ออบเจ็กต์ซ้อนและ Buffer ยังเป็นตัวเดิม จึงควรรอให้งานเสร็จก่อนแก้ค่า

หากใช้ไดรเวอร์โดยตรง `.withClient()` ทำให้ `close()` และ `closeAll()` รอจนงานใน callback จบ ตัวอย่างนี้ใช้ PostgreSQL

```js
const rows = await rouga('CRM').withClient(async pool => {
  const result = await pool.query('SELECT $1::int AS id', [42])
  return result.rows
})
```

ใช้ client ที่ callback ได้รับและรอทุกงานให้เสร็จก่อนออกจาก callback หากเรียก handle เดิมซ้ำภายใน callback หรือใช้ transaction ที่จบแล้ว จะเกิด `ERR_ROUGA_TRANSACTION` สำหรับงานที่ต้องจอง connection เดียว ให้ใช้ `.transaction()`

เพิ่ม `env.rouga` ลงใน `.gitignore` ของแอปด้วย หากมี `#` หรือช่องว่างให้ครอบค่าด้วยเครื่องหมายคำพูด สำหรับ URL ให้เข้ารหัสอักขระพิเศษในชื่อผู้ใช้และรหัสผ่าน ระวังการพิมพ์ค่าคอนฟิกหรือข้อผิดพลาดจาก SDK ซึ่งอาจมีข้อมูลลับ

## ทางเลือกสำหรับคลาวด์และ NoSQL

- PostgreSQL ที่โฮสต์บนคลาวด์ใช้ URL ของผู้ให้บริการกับ `pg` ได้ หากเลือก Neon SDK ให้ตั้ง `DRIVER=neon` พร้อม PostgreSQL URL
- Turso ใช้ `libsql://` กับ `@libsql/client` ส่ง token ทาง `PASSWORD` หรือ `options.authToken`
- ClickHouse และ BigQuery เรียก `.sql()` ได้ ส่วน PlanetScale HTTP v2 รับ SQL แบบคงที่ หากต้องผูกค่าให้ใช้ `mysql`
- MongoDB, Redis, DynamoDB และ Supabase SDK ใช้ `.connect` เพื่อเรียกเมธอดเฉพาะของแต่ละตัว เช่น `const reports = (await rouga('DOCS').connect).db('reports')` หากต้องการส่ง SQL ไปยัง Supabase ให้ใช้ PostgreSQL URL ของฐานนั้น
- ดู[รายชื่อไดรเวอร์และชื่อแพ็กเกจ](README.md#driver-reference) หรือ[เพิ่มตัวเชื่อมต่อของตนเอง](README.md#add-a-driver) ได้โดยไม่ต้องแก้แกนหลัก

รัน `npm test` เพื่อตรวจชนิดข้อมูลและทดสอบการทำงาน หรือ `npm run bench` เพื่อเปรียบเทียบการเรียก SQLite โดยตรงกับการเรียกผ่าน Rouga

## ทดสอบ SQL Server, MySQL และ PostgreSQL พร้อมกัน

ในโฟลเดอร์ซอร์สโค้ดให้ใช้ Docker ที่รองรับ Linux containers และ Compose รุ่นที่มี `--wait` การทดสอบนี้ใช้ SQL Server 2022 Developer สำหรับงานพัฒนาและทดสอบ โดยไฟล์ Compose กำหนด `ACCEPT_EULA=Y` ตาม[เงื่อนไขของ Microsoft](https://learn.microsoft.com/en-us/sql/linux/quickstart-install-connect-docker?view=sql-server-ver16)

```sh
npm ci
npm run db:up
npm run bench:db
npm run db:down
```

`db:up` สร้างรหัสผ่านสุ่มใน `bench/env.rouga` เฉพาะเมื่อยังไม่มีไฟล์ แล้วเปิดฐานบน localhost ที่พอร์ต 11433, 13306 และ 15432 ตามลำดับ ตัวทดสอบใช้ไฟล์นี้แยกจาก `env.rouga` ของแอป และตรวจค่าทุกแถวจากทั้งสามฐาน

ผลอยู่ที่ `bench/results/databases.json` ดูค่า `batch` สำหรับเวลาที่รอให้ครบสามฐานต่อรอบ ค่า p95 หมายถึง 95% ของชุดคำสั่งใช้เวลาไม่เกินค่านี้ ส่วน `db:down` จะลบคอนเทนเนอร์และโวลุ่มของชุดทดสอบ ห้ามใช้โวลุ่มนี้เก็บข้อมูลที่ต้องการรักษาไว้
