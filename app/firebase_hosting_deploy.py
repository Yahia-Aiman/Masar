#!/usr/bin/env python3
"""
Masar Direct Firebase Hosting Deployer & Live Version Comparator
Zero-dependency Python 3 stdlib implementation of Firebase Hosting REST API v1beta1:
- Compares local PC Masar version against live https://<projectId>.web.app/version.json
- Deploys D:\\gemini\\Masar\\mobile\\ directly to Firebase Hosting in ~2 seconds using gzipped SHA-256 uploads
  (ZERO Node/npm, ZERO 315 MB CLI, ZERO Cloud Shell!)
"""

import datetime
import gzip
import hashlib
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

HOSTING_API = "https://firebasehosting.googleapis.com/v1beta1"

LOCAL_VERSION_INFO = {
    "version": "4.0.0",
    "build": "2027.01.02.45",
    "releasedAt": "2027-01-02T06:35:00+02:00",
    "changes": [
        "ترقية نظام الدرجات والليدربورد الشامل (v44): تقسيمة ديناميكية لكل مادة (60/40، 50/50، 65/35، 50/0 بدون فاينال ومجاميع مخصّصة) مع سحب ونقل تفاعلي بين أعمال السنة والفاينال وحساب تلقائي فوري، حساب تلقائي للسقف أقل من 60، إحصائيات ومدرج تكراري بعمود الفائض مخفية افتراضياً وتُفتح بزر، ليدربورد كامل (الترتيب الرسمي مقابل المؤقت للحمل الجزئي + ليدربورد مستقل لكل مادة + روابط نظيفة بدون ID)، وضع الخصوصية والوضع المجهول الصادق، إصلاح الأسامي العربية المعكوسة، وتقوية إعادة محاولة التحديث الإجباري",
        "تقوية أمنية شاملة (v43): عزل بيانات الأدمن في config/admins بعيداً عن public/catalog، فرض التحقق الذري المشدد (Google auth + email_verified + serverTimestamp) في firestore.rules، مصدر موحّد للقواعد (/api/cloud/firestore-rules)، رفع حد كلمة مرور الأدمن إلى 12 خانة مع تدوير الجلسات وحماية CSRF/Origin، نظام أكواد التفعيل السرية الاختياري (Claim Codes) لمنع حجز أرقام الآخرين، ومنع سباق التحقق وتنظيف الكاش بالكامل عند تسجيل الخروج",
        "حرية كاملة للأدمن لتغيير الرقم الجامعي ومعاينة جميع الطلاب على الموبايل والكمبيوتر + دخول الأدمن باسم مستخدم وكلمة مرور (مستقل عن الجيميل) + تغيير كلمة المرور بسهولة (6 خانات فأكثر) وإدارة حسابات الأدمن السحابية (adminUids)",
        "قفل ربط الرقم الجامعي بحساب جوجل 1-لـ-1 نهائياً على السيرفر والواجهة (student_grade_links) لمنع تغيير الرقم الجامعي أو الاطلاع على درجات طلاب آخرين، مع فك الربط الكامل من لوحة الأدمن فقط",
        "إعادة تصميم لوحة الإدارة (Admin Studio) بـ 6 مراكز منظمة بالمجلدات + مجلدات درجات المواد ودعم درجات البونص (allowOverMax) وماسح تنظيف الضوضاء في الكتالوج",
        "إضافة وضع ساعة الإيقاف (Stopwatch) في المذاكرة على الكمبيوتر والموبايل مع قرص 60 شرطة وعرض مباشر في الجزيرة الديناميكية وحفظ الجلسات",
        "ميزة التحديث الإجباري عن بُعد (Force Update) للأجهزة القديمة من لوحة الأدمن + مزامنة OneDrive/SharePoint الذكية v3 (اكتشاف تلقائي ومطابقة المواد وعزل شيتات الدرجات)",
        "تحسين مستكشف ملفات Teams بتصميم نظيف وهادئ + نافذة إعدادات الطالب من 3 تبويبات + حارس Gemini AI Guardian لفحص السحب وتشخيص أخطاء التحميل",
        "إخفاء رقم المقعد والقاعة والدور من مواعيد الامتحانات المشتركة لباقي الطلاب (تظهر لهم المواعيد واسم المبنى فقط) مع بقاء تفاصيلك الكاملة خاصة بحسابك أنت + تنظيف تلقائي للمهام القديمة عند الطلاب",
        "إصلاح حلقة المزامنة المتكررة («جاري المزامنة» بتظهر وتختفي) ومنع اهتزاز/زحزحة أزرار الشريط العلوي أثناء المزامنة + إصلاح تكرار المواد في تبويب «الدرجات» ومنع تسريب المواد غير المنشورة للسحابة",
        "إزالة روابط Microsoft Teams المكرّرة/الشبحية عند وجود نسخة Google Drive للملف، وتفضيل Google Drive في الترتيب، وإظهار «معاينة» و«تحميل» فقط لملفات Drive/المحلية بينما روابط Teams تظهر بوضوح كـ «فتح في Teams»",
        "رفع حد نشر الدرجات من 400 إلى 5000 طالب بالرفع الدفعي السريع (:commit) لوصول درجات جميع الطلاب + إظهار أسماء المواد الحقيقية بدلاً من أكواد CRS100/CRS103 في عداد الفاينال والبطاقات",
        "إضافة لوحة «المستخدمون والتشخيص» للأدمن (user_presence) لمعرفة عدد الحسابات والمواد المسجّلة ورقم النسخة وآخر خطأ مزامنة بخصوصية كاملة + زر «إرسال تشخيص للأدمن» في إعدادات الموبايل",
        "إصلاح حفظ ومزامنة المواد على الموبايل (حفظ فوري للـ 6 مواد ومنع الكتابة العكسية من الذاكرة أو التعليق على روابط Drive/SharePoint)",
        "عدم إضافة المواعيد المتأخرة عند سحب أو تسجيل مادة جديدة + فصل المهام بدون موعد في تبويب «بدون موعد» مستقل عن البطاقات والمواعيد العادية",
        "إصلاح نهائي لمزامنة المواد المسجّلة: منع مسح المواد من المزامنة الخلفية في الخلفية + إزالة تكرار المواد التي تشترك في catalogCourseId + استعادة تلقائية عند التشغيل",
        "إصلاح P0: توقيت مستقل لمزامنة المواد المسجّلة (enrolledUpdatedAt) لمنع تقليص مواد الديسكتوب على الموبايل + توحيد IndexedDB + رفع مجزّأ لأرشيفات General.zip حتى 1 GB وملفات حتى 250 MB",
        "ترقية الجاهزية للإنتاج: تحقق حقيقي من صلاحية Google Drive (drive.file) عبر tokeninfo + إصلاح تلقائي بضغطة «منح الصلاحيات واستكمال الرفع» + تشفير الأسرار على Windows بـ DPAPI",
        "طابور مزامنة دائم (10 حالات) يستأنف تلقائياً بعد إعادة التشغيل أو عودة الإنترنت + منع التكرار بـ SHA-256 و Resumable Upload للملفات الكبيرة",
        "مركز التكاملات (Google Drive / Microsoft Teams / موقع الموبايل) + صفحة صحة النظام (14 فحصاً وإصلاحات آمنة) + سجل نشاط قابل للبحث والتصدير + نظام نسخ احتياطي واستعادة متحقق منه بـ SHA-256",
        "تبسيط نسخة الموبايل (PWA v27) لتصبح رفيق الطالب السريع: عرض المواعيد والدرجات والمحاضرات ومعاينة Google Drive وتعليم «تم ✓» وإضافة مهام شخصية بسيطة (بدون OCR أو لوحة الإدارة — كلها متاحة على الكمبيوتر)",
        "إضافة المراجع الذكي بـ Gemini 2.5 Flash على الديسكتوب: فلترة تلقائية عند السحب، مراجعة صندوق المراجعة بضغطة واحدة، وتنظيف المواعيد المشبوهة بمعاينة آمنة",
        "إضافة نطاق الحفظ الصريح (للجميع / لنفسي فقط / لنفسي وللجميع) واستيراد مجلد General محلياً لأصحاب نسخة الديسكتوب",
        "تجهيز كامل لتجربة الأصدقاء على الموبايل: سحب تلقائي للكتالوج المشترك (public/catalog)، مزامنة الدرجات الشخصية بخصوصية تامة لكل رقم جامعي، وإزالة المادة تلقائياً عند إلغاء تسجيلها",
        "إضافة المخطط الزمني الأفقي (خط زمني) ولوحة الإدارة المتكاملة (Admin Studio) بنفس ثيم مسار الحالي مع فصل المسودات والنشر المجدول والدرجات الدقيقة",
        "إصلاح زر التحديث ومزامنة الدرجات الفورية على الموبايل (getDocFromServer + spinner + توست واضح) وإضافة تعديل شيتات الدرجات المنشورة للأدمن",
        "إصلاح تخطيط «العد التنازلي للفاينال» وقسم «المحاضرات» على الموبايل بتصميم متجاوب كامل (قائمة اختيار مادة، breadcrumbs أفقية، وبطاقات 44px بدون scroll أفقي)",
        "إضافة كتالوج المواد المركزي (Course Catalog) مع مزامنة Delta ذكية ووضع الإدارة (Admin) المحمي بكلمة مرور مشفّرة (scrypt)، وتخزين ملفات PDF أوفلاين في IndexedDB، والنشر المباشر من إضافة Teams",
        "إضافة ميزة «مسح صورة (OCR) والدمج الذكي» على الموبايل والكمبيوتر: استخراج النص العربي والإنجليزي + جداول القاعات وأرقام المقاعد (نظام ابن الهيثم وغيره) ودمج كل الامتحانات دفعة واحدة تلقائياً بدون تكرار",
        "مزامنة تصميم الموبايل (PWA) مع الكمبيوتر: لوحة كانبان ثلاثية الأعمدة (انتظار / قيد التنفيذ / مكتملة) مع التبديل بين القائمة والبورد وأزرار نقل سريعة، شريط أشهر وأيام تفاعلي، بطاقة أولوية ومؤشر تقدّم الفصل، أدوات سريعة، المواعيد القادمة، أشرطة تقدّم المواد، وشارة احتفال بالإنجاز",
        "ترقية الخط العربي إلى IBM Plex Sans Arabic بأوزانه الرسمية (400/500/600/700) وضبط المسافات لمنع خروج أي نص خارج الإطارات على الكمبيوتر والموبايل",
        "تصميم عربي جديد بالكامل (Glass-Dock) للكمبيوتر والموبايل: شريط علوي عائم، جزيرة ديناميكية للمؤقت والمزامنة، مخطط موحّد (قائمة / بطاقات زمنية / أسبوع / شهر / لوحة)، وضع المذاكرة مع ملاحظات تلقائية ومؤقت 61 شرطة، ودرج تخصيص الواجهة",
        "إصلاح تسجيل الدخول السحابي (/cloud-login) وتنظيم إعدادات الكمبيوتر في 5 تبويبات مع تنقل بلوحة المفاتيح",
        "إطلاق مسار v4.0.0 (الباقة ج): عدّاد تنازلي لامتحانات الفاينال مع قائمة مراجعة المحاضرات",
        "حاسبة درجات أعمال السنة وتوقع الدرجة المطلوبة في الفاينال (A / B+ / B / نجاح) مزامَنة بين الكمبيوتر والموبايل",
        "تصدير تقويم .ics مباشرة من الموبايل أوفلاين + قاعات الامتحانات وتنبيهَي 24 ساعة وساعتين",
        "ملخص يومي عبر تليجرام + صفحة تشخيص النظام وتنظيف الملفات اليتيمة من الإعدادات",
    ],
}

ALLOWED_DEPLOY_FILES = {
    "index.html",
    "mobile-app.js",
    "whatsapp-chat.js",
    "whatsapp-chat.css",
    "masar-ui-core.js",
    "masar-redesign.css",
    "masar-idb.js",
    "masar-catalog.js",
    "masar-teams-explorer.js",
    "masar-teams-explorer.css",
    "masar-grading-engine.js",
    "masar-personal-grades.js",
    "masar-personal-grades.css",
    "masar-leaderboard-hub.js",
    "masar-leaderboard-hub.css",
    "masar-phase1-admin.js",
    "masar-phase1-admin.css",
    "masar-timeline-planner.js",
    "masar-timeline-planner.css",
    "ar.ttf",
    "arb.ttf",
    "en.ttf",
    "enb.ttf",
    "evening.svg",
    "Noto-license.txt",
    "Inter-license.txt",
    "mobile-pwa.css",
    "style.css",
    "desktop-extras.css",
    "sw.js",
    "manifest.webmanifest",
    "version.json",
    "firebase-config.js",
    "supabase-config.js",
    "masar-supabase-adapter.js",
    "masar.svg",
    "masar-night.jpg",
    "ibm-plex-arabic-400.woff2",
    "ibm-plex-arabic-500.woff2",
    "ibm-plex-arabic-600.woff2",
    "ibm-plex-arabic-700.woff2",
    "inter-bold.woff2",
    "inter-regular.woff2",
    "LICENSE-IBMPlex.txt",
    "LICENSE-Inter.txt",
    "icon-192.png",
    "icon-512.png",
    "apple-touch-icon.png",
}


def _sync_local_version_from_mobile_json(mobile_dir: Path = None) -> dict:
    """MASAR_SYNC_MOBILE_VERSION_V1: Keep LOCAL_VERSION_INFO synced with mobile/version.json so deploys and Force Update always target the real latest mobile build."""
    try:
        mdir = mobile_dir if mobile_dir is not None else (Path(__file__).resolve().parent.parent / "mobile")
        vp = mdir / "version.json"
        if vp.is_file():
            data = json.loads(vp.read_text(encoding="utf-8"))
            if isinstance(data, dict) and str(data.get("build") or "").strip():
                bt = lambda s: tuple(int(x) if x.isdigit() else 0 for x in str(s or "").split("."))
                if bt(data.get("build")) >= bt(LOCAL_VERSION_INFO.get("build")):
                    LOCAL_VERSION_INFO["version"] = str(data.get("version") or LOCAL_VERSION_INFO.get("version") or "4.0.0")
                    LOCAL_VERSION_INFO["build"] = str(data.get("build")).strip()
                    if data.get("releasedAt"):
                        LOCAL_VERSION_INFO["releasedAt"] = str(data.get("releasedAt"))
                    if isinstance(data.get("changes"), list) and data.get("changes"):
                        LOCAL_VERSION_INFO["changes"] = list(data.get("changes"))
    except Exception:
        pass
    return LOCAL_VERSION_INFO

_sync_local_version_from_mobile_json()

def write_local_version_json(mobile_dir: Path) -> Path:
    mobile_dir.mkdir(parents=True, exist_ok=True)
    _sync_local_version_from_mobile_json(mobile_dir)
    vpath = mobile_dir / "version.json"
    vpath.write_text(json.dumps(LOCAL_VERSION_INFO, ensure_ascii=False, indent=2), encoding="utf-8")
    return vpath


def check_live_web_version(hosting_url: str) -> dict:
    """Fetches live <hosting_url>/version.json and compares it with LOCAL_VERSION_INFO."""
    base = str(hosting_url or "").strip().rstrip("/")
    checked_at = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
    result = {
        "ok": True,
        "hostingUrl": base,
        "local": LOCAL_VERSION_INFO,
        "web": None,
        "upToDate": False,
        "status": "unknown",
        "checkedAt": checked_at,
        "error": "",
    }
    if not base:
        result["status"] = "no_url"
        result["error"] = "لم يتم ضبط رابط استضافة الموبايل بعد."
        return result

    url = f"{base}/version.json?t={int(time.time())}"
    try:
        req = urllib.request.Request(url, headers={"Cache-Control": "no-cache", "User-Agent": "MasarDesktop/3.5"})
        with urllib.request.urlopen(req, timeout=8) as resp:
            raw = resp.read().decode("utf-8", errors="ignore")
            web_info = json.loads(raw)
        result["web"] = web_info
        same = (
            str(web_info.get("version") or "") == LOCAL_VERSION_INFO["version"]
            and str(web_info.get("build") or "") == LOCAL_VERSION_INFO["build"]
        )
        result["upToDate"] = same
        result["status"] = "up_to_date" if same else "outdated"
        return result
    except urllib.error.HTTPError as e:
        if e.code == 404:
            # Older mobile deploy existed before version.json was introduced -> outdated!
            result["web"] = {"version": "3.0.0 (إصدار قديم)", "build": "legacy", "changes": []}
            result["upToDate"] = False
            result["status"] = "outdated"
            return result
        result["ok"] = False
        result["status"] = "error"
        result["error"] = f"HTTP {e.code}"
        return result
    except Exception as e:
        result["ok"] = False
        result["status"] = "error"
        result["error"] = str(e)[:180]
        return result


def _api_json(url: str, access_token: str, method: str = "GET", payload: dict = None) -> dict:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8") if payload is not None else None
    headers = {
        "Authorization": f"Bearer {access_token.strip()}",
        "Content-Type": "application/json",
    }
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            raw = resp.read().decode("utf-8", errors="ignore")
            return json.loads(raw) if raw.strip() else {}
    except urllib.error.HTTPError as e:
        detail = ""
        try:
            detail = e.read().decode("utf-8", errors="ignore")[:400]
        except Exception:
            pass
        raise RuntimeError(f"Firebase Hosting API {e.code}: {detail}")


def deploy_mobile_to_firebase_hosting(project_id: str, access_token: str, mobile_dir: Path) -> dict:
    """
    Publishes all files in mobile_dir directly to https://<project_id>.web.app
    using Firebase Hosting REST API v1beta1.
    """
    site_id = str(project_id or "").strip()
    tok = str(access_token or "").strip()
    if not site_id or not tok:
        raise RuntimeError("Missing projectId or Google OAuth access token for Firebase Hosting")
    if not mobile_dir.exists():
        raise RuntimeError(f"Mobile directory not found: {mobile_dir}")

    # Always stamp latest version.json before deploying
    write_local_version_json(mobile_dir)

    # 1. Collect & gzip-hash all deployable static files
    files_map = {}
    gzip_by_hash = {}
    for f in sorted(mobile_dir.iterdir()):
        if not f.is_file():
            continue
        if f.name not in ALLOWED_DEPLOY_FILES:
            continue
        raw = f.read_bytes()
        gz = gzip.compress(raw, compresslevel=6, mtime=0)
        h = hashlib.sha256(gz).hexdigest()
        files_map["/" + f.name] = h
        gzip_by_hash[h] = gz

    if not files_map:
        raise RuntimeError("No deployable files found in mobile directory")

    # 2. Create new Firebase Hosting version with no-cache headers for sw.js & version.json
    ver_resp = _api_json(
        f"{HOSTING_API}/sites/{urllib.parse.quote(site_id)}/versions",
        tok,
        method="POST",
        payload={
            "config": {
                "headers": [
                    {
                        "glob": "**",
                        "headers": {
                            "X-Content-Type-Options": "nosniff",
                            "X-Frame-Options": "DENY",
                            "Referrer-Policy": "strict-origin-when-cross-origin",
                        },
                    },
                    {"glob": "/sw.js", "headers": {"Cache-Control": "no-cache, no-store, must-revalidate"}},
                    {"glob": "/version.json", "headers": {"Cache-Control": "no-cache, no-store, must-revalidate"}},
                    {"glob": "/index.html", "headers": {"Cache-Control": "no-cache, no-store, must-revalidate"}},
                    {"glob": "/mobile-app.js", "headers": {"Cache-Control": "no-cache, no-store, must-revalidate"}},
                    {"glob": "/masar-redesign.css", "headers": {"Cache-Control": "no-cache, no-store, must-revalidate"}},
                    {"glob": "/masar-ui-core.js", "headers": {"Cache-Control": "no-cache, no-store, must-revalidate"}},
                    {"glob": "/masar-idb.js", "headers": {"Cache-Control": "no-cache, no-store, must-revalidate"}},
                    {"glob": "/masar-catalog.js", "headers": {"Cache-Control": "no-cache, no-store, must-revalidate"}},
                    {"glob": "/masar-personal-grades.js", "headers": {"Cache-Control": "no-cache, no-store, must-revalidate"}},
                    {"glob": "/masar-personal-grades.css", "headers": {"Cache-Control": "no-cache, no-store, must-revalidate"}},
                    {"glob": "/masar-teams-explorer.js", "headers": {"Cache-Control": "no-cache, no-store, must-revalidate"}},
                    {"glob": "/masar-teams-explorer.css", "headers": {"Cache-Control": "no-cache, no-store, must-revalidate"}},
                    {"glob": "/whatsapp-chat.css", "headers": {"Cache-Control": "no-cache, no-store, must-revalidate"}},
                    {"glob": "/whatsapp-chat.js", "headers": {"Cache-Control": "no-cache, no-store, must-revalidate"}},
                    {"glob": "/mobile-pwa.css", "headers": {"Cache-Control": "no-cache, no-store, must-revalidate"}},
                    {"glob": "/desktop-extras.css", "headers": {"Cache-Control": "no-cache, no-store, must-revalidate"}},
                ]
            }
        },
    )
    version_name = ver_resp.get("name")
    if not version_name:
        raise RuntimeError("Firebase Hosting did not return a version name")

    # 3. Populate file manifest -> Firebase tells us which hashes actually need uploading
    pop_resp = _api_json(
        f"{HOSTING_API}/{version_name}:populateFiles",
        tok,
        method="POST",
        payload={"files": files_map},
    )
    upload_url = str(pop_resp.get("uploadUrl") or "").rstrip("/")
    required_hashes = list(pop_resp.get("uploadRequiredHashes") or [])

    # 4. Upload only changed gzipped blobs
    uploaded_count = 0
    for h in required_hashes:
        gz_bytes = gzip_by_hash.get(h)
        if gz_bytes is None:
            continue
        req = urllib.request.Request(
            f"{upload_url}/{h}",
            data=gz_bytes,
            headers={
                "Authorization": f"Bearer {tok}",
                "Content-Type": "application/octet-stream",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            if resp.status >= 400:
                raise RuntimeError(f"Upload failed ({resp.status}) for hash {h[:10]}")
        uploaded_count += 1

    # 5. Finalize version
    _api_json(
        f"{HOSTING_API}/{version_name}?update_mask=status",
        tok,
        method="PATCH",
        payload={"status": "FINALIZED"},
    )

    # 6. Release live to https://<site_id>.web.app
    rel_resp = _api_json(
        f"{HOSTING_API}/sites/{urllib.parse.quote(site_id)}/releases?versionName={urllib.parse.quote(version_name)}",
        tok,
        method="POST",
        payload={},
    )

    live_url = f"https://{site_id}.web.app"
    return {
        "ok": True,
        "liveUrl": live_url,
        "version": LOCAL_VERSION_INFO["version"],
        "build": LOCAL_VERSION_INFO["build"],
        "totalFiles": len(files_map),
        "uploadedFiles": uploaded_count,
        "releaseName": rel_resp.get("name", ""),
        "deployedAt": datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z"),
    }
