# AXEL ERP

إدارة حسابات Amazon داخل Workspaces، بواجهة Tabler RTL وPostgreSQL مستقلة في Docker.

## تقسيم المشروع

```text
apps/
  api/src/
    modules/          auth, workspaces, reports, operations, notifications, admin, sync
    repositories/     PostgreSQL + encrypted settings
    integrations/     Amazon SP-API + Google Sheets
    database/         connection pool, transactions, migration runner
    server.js         HTTP API
    worker.js         durable report jobs + periodic synchronization
    orders-worker.js  direct Orders API updates + durable PostgreSQL checkpoints
  web/src/
    pages/            separate page components
    core.js           HTTP, formatting, workspace/account state
    navigation.js     sidebar and page groups
    styles.css        AXEL styling on actual @tabler/core RTL
packages/domain/      pure business calculations + report parsers
database/migrations/  versioned PostgreSQL schema
infra/docker/         API, Nginx web and backup service
tools/migration/      SQLite importer + business reconciliation
docs/                 architecture, operations, migration
legacy/sqlite-v1/     preserved previous release, not active code
```

قاعدة البيانات **ليست ملفًا داخل الكود**. خدمة `db` تستخدم PostgreSQL 17، وتحفظ الملفات في Docker volume اسمه `axel-erp_postgres_data`، داخل الحاوية `/var/lib/postgresql/data`. لا يوجد منفذ PostgreSQL مفتوح على الجهاز.

## التشغيل

من `D:\Axel ERP`:

```powershell
docker compose up -d --build --wait
```

افتح [AXEL](http://localhost:3000). البيانات والحسابات المرحّلة محفوظة؛ إعادة بناء الصور لا تمسحها. **لا تستخدم `down -v` مع بيانات العمل.**

داخل شبكة الشركة: [http://DESKTOP-BJADPLU:3000](http://DESKTOP-BJADPLU:3000). راجع [إعداد الوصول الداخلي](docs/lan-access.md) لقاعدة Firewall والتحقق من اسم الجهاز.

كلمة مرور PostgreSQL في `storage/secrets/postgres_password`، ومفتاح التشفير داخل volume `axel-erp_app_keys`. كلاهما خارج Git وصور التطبيق. للتثبيت الجديد: انسخ `.env.example` إلى `.env` وأنشئ ملف كلمة مرور عشوائية قبل التشغيل. أول تسجيل ينشئ المالك في القاعدة الفارغة؛ أي تسجيل لاحق يحتاج تفعيل المالك.

- اختر Workspace، ثم «كل الحسابات» للتجميع أو حسابًا للعمل عليه منفردًا.
- النطاق يطبق في الخادم على الجداول والتصدير والتقارير والرفع والإشعارات والمهام والربط.
- شيت المنتجات مشترك لحسابات الورك سبيس؛ إدارته تتطلب اختيار «كل الحسابات».
- المستخدمون على مستوى النظام. المالك يصل لكل الورك سبيس، والعضو لمساحات عضويته فقط.
- الطلبات من Orders API داخل Docker كل خمس دقائق بعد اكتمال الدورة؛ تقارير الطلبات للمراجعة اليومية. باقي المصادر دورية، والشامل كل ست ساعات حسب تجهيز Amazon للتقارير.
- حالة القراءة المباشرة في إعدادات الربط ← حسابات Amazon. راجع [تشغيل Orders API محليًا](docs/direct-orders.md).
- صافي الربح يظهر غير مكتمل عند غياب تكاليف أو عدم اكتمال تغطية التسويات.

راجع [البنية](docs/architecture.md)، [التشغيل والاستعادة](docs/operations.md)، و[الترحيل](docs/migration.md).

كل جداول البيانات تدعم [الفلاتر الذكية والرسوم](docs/filters-and-charts.md): شروط مركبة، نطاقات أرقام وتواريخ، اختيارات متعددة، فلاتر محفوظة على الجهاز، ورسوم مبنية على كامل النتائج المفلترة مع تصدير نفس النتائج.

جرس [الإشعارات](docs/notifications.md) يعرض قائمة مختصرة تتحدّث كل 10 ثوانٍ، مع غير المقروء وصوت قابل للكتم وزر تجربة الصوت.

صفحة **جدول تكاليف Google Sheets** تعرض بيانات الشيت وتفاصيل تكلفة US وUK حسب الحساب، مع فلاتر وتصدير. راجع [مصدر التكلفة وإعداد القراءة التلقائية](docs/google-sheets.md).

راجع [تحسينات تحميل البيانات وقياسات الأداء](docs/performance.md).

صفحة **أحداث Amazon** تجهّز استقبال الأحداث من وسيط موثّق، مع سجل ومنع التكرار وإعادة المحاولة. AWS لم يُفعّل بعد؛ راجع [مراحل الربط والتشغيل](docs/amazon-events.md).

راجع [تنظيم القوائم والبحث والفلاتر وتفضيلات الجداول](docs/list-experience.md).
