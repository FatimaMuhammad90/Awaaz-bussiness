import { t } from './i18n';

// Action and result wording: a short label plus names and numbers. English is shown only when the user switches to it.
// NOTE: have native speakers check these, especially Balochi and Saraiki.
const keys = [
  'create_customer', 'set_customer_phone', 'create_invoice', 'record_payment', 'apply_discount', 'add_stock',
  'send_reminder', 'sales_today', 'who_owes', 'customer_balance', 'best_customer', 'stock_check',
  'rs', 'none', 'customer', 'amount', 'items', 'name', 'phone', 'qty', 'price',
  'unclear', 'unsupported', 'missing', 'error', 'unavailable', 'phone_used', 'over_due', 'no_due', 'discount_big',
];
const table = {
  urd: ['نیا گاہک', 'فون نمبر', 'بل', 'رقم ملی', 'رعایت', 'سٹاک شامل', 'یاد دہانی', 'آج کا حساب', 'کس کے ذمے', 'باقی رقم', 'بہترین گاہک', 'سٹاک',
    'روپے', 'کچھ نہیں', 'گاہک کا نام', 'رقم', 'چیز', 'نام', 'فون نمبر', 'تعداد', 'قیمت',
    'آواز صاف نہیں، دوبارہ بولیں', 'یہ کام ابھی نہیں ہو سکتا', 'یہ بتائیں', 'نہیں ہوا، دوبارہ کوشش کریں', 'آواز کی سہولت ابھی بند ہے', 'یہ نمبر پہلے سے موجود ہے', 'رقم باقی سے زیادہ ہے', 'کچھ باقی نہیں', 'رعایت بل سے زیادہ ہے'],
  pnb: ['نواں گاہک', 'فون نمبر', 'بل', 'رقم ملی', 'رعایت', 'سٹاک پایا', 'یاد دہانی', 'اج دا حساب', 'کہدے ذمے', 'باقی رقم', 'ودھیا گاہک', 'سٹاک',
    'روپئے', 'کجھ نئیں', 'گاہک دا ناں', 'رقم', 'چیز', 'ناں', 'فون نمبر', 'گنتی', 'مل',
    'واج صاف نئیں، فیر بولو', 'ایہہ کم حالے نئیں ہو سکدا', 'ایہہ دسو', 'نئیں ہویا، فیر کوشش کرو', 'واج والی سہولت حالے بند اے', 'ایہہ نمبر پہلاں توں ہے', 'رقم باقی توں ودھ اے', 'کجھ باقی نئیں', 'رعایت بل توں ودھ اے'],
  pus: ['نوی پېرودونکی', 'د تلیفون شمېره', 'بیل', 'پیسې ترلاسه شوې', 'تخفیف', 'سټاک زیات', 'یادونه', 'د نن حساب', 'پور په چا دی', 'پاتې پیسې', 'غوره پېرودونکی', 'سټاک',
    'روپۍ', 'هیڅ نشته', 'د پېرودونکي نوم', 'پیسې', 'شی', 'نوم', 'د تلیفون شمېره', 'شمېر', 'بیه',
    'غږ روښانه نه دی، بیا ووایاست', 'دا کار لا نه شي کېدای', 'دا ووایاست', 'ونشو، بیا هڅه وکړئ', 'د غږ خدمت اوس بند دی', 'دا شمېره مخکې شته', 'پیسې له پور څخه زیاتې دي', 'پور نشته', 'تخفیف له بیل څخه زیات دی'],
  bal: ['نوکیں گراک', 'فون نمبر', 'بل', 'زر رستگ', 'رعایت', 'سٹاک گیش', 'یاد دہانی', 'مروچی حساب', 'کئی سرا زر انت', 'پشت کپتگیں زر', 'شرتریں گراک', 'سٹاک',
    'کلدار', 'ہچ نیست', 'گراک ءِ نام', 'زر', 'چیز', 'نام', 'فون نمبر', 'کچ', 'کیمت',
    'توار ساپ نہ انت، پدا بگوش', 'اے کار انگت نہ بیت', 'اے بگوش', 'نہ بوت، پدا جہد کن', 'توار ءِ سروس انوں بند انت', 'اے نمبر پیسر ءَ ہست', 'زر پشت کپتگیں ءَ چہ گیش انت', 'ہچ پشت نہ کپتگ', 'رعایت بل ءَ چہ گیش انت'],
  snd: ['نئون گراهڪ', 'فون نمبر', 'بل', 'رقم ملي', 'رعايت', 'اسٽاڪ وڌايو', 'ياد ڏياري', 'اڄ جو حساب', 'ڪنهن تي رقم', 'رهيل رقم', 'بهترين گراهڪ', 'اسٽاڪ',
    'رپيا', 'ڪجهه ناهي', 'گراهڪ جو نالو', 'رقم', 'شيءِ', 'نالو', 'فون نمبر', 'تعداد', 'قيمت',
    'آواز صاف ناهي، ٻيهر ڳالهايو', 'هي ڪم اڃا نٿو ٿي سگهي', 'هي ٻڌايو', 'نه ٿيو، ٻيهر ڪوشش ڪريو', 'آواز جي سهولت هاڻي بند آهي', 'هي نمبر اڳ ۾ موجود آهي', 'رقم رهيل کان وڌيڪ آهي', 'ڪجهه رهيل ناهي', 'رعايت بل کان وڌيڪ آهي'],
  skr: ['نواں گاہک', 'فون نمبر', 'بل', 'رقم ملی', 'رعایت', 'سٹاک ودھایا', 'یاد ڈیوائی', 'اڄ دا حساب', 'کیندے ذمے', 'باقی رقم', 'چنڳا گاہک', 'سٹاک',
    'روپئے', 'کجھ کائنی', 'گاہک دا ناں', 'رقم', 'شئے', 'ناں', 'فون نمبر', 'تعداد', 'مل',
    'آواز صاف کائنی، ولا ٻولو', 'ایہ کم اڄݨ کائنی تھی سڳدا', 'ایہ ݙساؤ', 'کائنی تھیا، ولا کوشش کرو', 'آواز دی سہولت ہݨ بند ہے', 'ایہ نمبر پہلے کنوں ہے', 'رقم باقی کنوں ودھ ہے', 'کجھ باقی کائنی', 'رعایت بل کنوں ودھ ہے'],
  en: ['New customer', 'Phone number', 'Invoice', 'Payment received', 'Discount', 'Stock added', 'Reminder', "Today's report", 'Who owes money', 'Balance', 'Best customer', 'Stock',
    'Rs', 'Nothing', 'customer name', 'amount', 'item', 'name', 'phone number', 'quantity', 'price',
    'I could not hear clearly. Say it again', 'I cannot do this yet', 'Please tell me', 'Something went wrong. Try again', 'Voice service is not available right now', 'This number is already saved', 'Amount is more than what is owed', 'Nothing is pending', 'Discount is larger than the bill'],
};

export const p = (lang, key) => (table[lang] || table.urd)[keys.indexOf(key)] || '';

const money = (lang, n) => {
  const v = Number(n).toLocaleString('en-US');
  return lang === 'en' ? `Rs ${v}` : `${v} ${p(lang, 'rs')}`;
};

/** Detail pieces of an action or result: only names and numbers. */
function details(lang, v = {}) {
  if (v.rows) return v.rows.length ? v.rows.map((r) => [r.name, r.qty !== undefined && `× ${r.qty}`, (r.due ?? r.total ?? r.price) !== undefined && money(lang, r.due ?? r.total ?? r.price)].filter(Boolean).join(' ')) : [p(lang, 'none')];
  return [
    v.customer || v.name,
    v.phone,
    ...(v.items || []).map((i) => `${i.name}${i.qty ? ` × ${i.qty}` : ''}${i.price ? ` · ${money(lang, i.price)}` : ''}`),
    v.number !== undefined && `#${v.number}`,
    v.qty !== undefined && `× ${v.qty}`,
    v.price !== undefined && money(lang, v.price),
    v.amount !== undefined && money(lang, v.amount),
    v.total !== undefined && money(lang, v.total),
    v.sales !== undefined && `${t(lang, 'sales')}: ${money(lang, v.sales)}`,
    v.bills !== undefined && `${t(lang, 'bills')}: ${v.bills}`,
    v.received !== undefined && `${t(lang, 'received')}: ${money(lang, v.received)}`,
    v.due !== undefined && `${t(lang, 'pending')}: ${money(lang, v.due)}`,
  ].filter(Boolean);
}

export const describe = (lang, code, vals) => [p(lang, code), ...details(lang, vals)];

/** The message of a command, in the owner's language. */
export function message(lang, c) {
  if (!c.messageCode) return '';
  if (c.messageCode === 'missing') {
    const fields = (c.missing || []).map((m) => p(lang, m.split(' ').pop())).filter(Boolean);
    return `${p(lang, 'missing')}: ${fields.join(lang === 'en' ? ', ' : '، ')}`;
  }
  return p(lang, c.messageCode) || p(lang, 'error');
}
