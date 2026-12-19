# 📊 AI Trading Analyst v5

PWA استاتیک برای تحلیل بازارهای مالی با موتور تکنیکال، اخبار و تقویم اقتصادی.

## ✨ امکانات
- ✅ موتور تکنیکال (EMA, RSI, MACD, ATR, Bollinger, Pivots, Structure, Patterns, Divergence)
- ✅ تحلیل چندتایم‌فریمی (15m, 1h, 4h, 1d)
- ✅ اخبار RSS از 5 منبع با تحلیل جهت
- ✅ تقویم اقتصادی Forex Factory (وقت تهران)
- ✅ قیمت لحظه‌ای کریپتو (Binance) + طلا (PAXG) + نقره + نفت + دلار ایران
- ✅ محاسبه طلای ۱۸ و سکه
- ✅ مدیریت ریسک خودکار (Position Sizing بر اساس ATR)
- ✅ صدور سیگنال اجرایی با سطوح دقیق Entry/SL/TP1-3
- ✅ کارنامه معاملات
- ✅ پشتیبان‌گیری JSON
- ✅ Dark/Light Mode + RTL + Responsive + PWA

## 🚀 نصب روی GitHub Pages
1. مخزن جدید بسازید
2. 6 فایل را آپلود کنید:
   - `index.html`
   - `style.css`
   - `app.js`
   - `sw.js`
   - `manifest.webmanifest`
   - `README.md`
3. Settings → Pages → Deploy from branch → `main` → `/ (root)`
4. بعد از ۲ دقیقه آدرس `https://USERNAME.github.io/REPO/` را باز کنید

## 📱 نصب روی iPhone
1. Safari → سایت را باز کنید
2. Share → Add to Home Screen
3. آیکون اضافه می‌شود

## ⚠️ محدودیت‌ها
- **دلار ایران**: نرخ مرجع (نه بازار آزاد)
- **طلای ۱۸ و سکه**: محاسبه‌ای (تقریبی)
- **نفت**: fallback در صورت قطع API
- **نقره**: در صورت قطع metals.live از نسبت طلا/نقره استفاده می‌شود
- **تقویم**: از allorigins proxy (ممکن است گاهی قطع شود)
- **سفارش‌ها**: فقط در localStorage — باید دستی در صرافی ثبت شوند
- **بدون Push Notification**: PWA بسته نمی‌تواند اسکن کند

## 🧮 امتیازدهی