// Test cases ported from PDFCraft-IN crates/redact/src/patterns.rs so the TypeScript matchers
// behave like the Rust originals. Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findPattern, findPii, replacePii } from '../dist/pii-patterns.mjs';

const found = (pattern, text) => {
    const chars = Array.from(text);
    return findPattern(pattern, chars).map((m) => chars.slice(m.start, m.end).join(''));
};

test('indian sensitive identifiers', () => {
    assert.deepEqual(found('pan', 'PAN: ABCDE1234F; not ABCD1234F.'), ['ABCDE1234F']);
    assert.deepEqual(
        found('aadhaar', 'IDs 234567890123, 2345 6789 0123 and 2345-6789-0123; not 123456789012.'),
        ['234567890123', '2345 6789 0123', '2345-6789-0123']
    );
    assert.deepEqual(found('gstin', 'GSTIN 27ABCDE1234F1Z5, not 00ABCDE1234F1Z5.'), ['27ABCDE1234F1Z5']);
    assert.deepEqual(
        found('indian-mobile', 'Call +91 98765 43210, 09876543210 or 91234-56789; not 5123456789.'),
        ['+91 98765 43210', '09876543210', '91234-56789']
    );
    assert.deepEqual(found('upi-id', 'Pay alice.smith@oksbi, bob-12@ybl; no x@y.'), ['alice.smith@oksbi', 'bob-12@ybl']);
    assert.deepEqual(found('ifsc', 'IFSC HDFC0001234; no HDFC1001234.'), ['HDFC0001234']);
    assert.deepEqual(found('passport', 'Passport A1234567, not AA1234567.'), ['A1234567']);
    assert.deepEqual(found('voter-id', 'EPIC ABC1234567, not AB1234567.'), ['ABC1234567']);
    assert.deepEqual(found('cin', 'CIN L12345MH2020PLC123456, not X12345MH2020PLC123456.'), ['L12345MH2020PLC123456']);
});

test('ip addresses are validated', () => {
    assert.deepEqual(found('ip-address', 'Hosts 192.168.1.1, 2001:db8::1; not 999.168.1.1 or 2001:db8:::1.'), ['192.168.1.1', '2001:db8::1']);
});

test('emails', () => {
    assert.deepEqual(found('email', 'Write to ada.lovelace+pdf@example.co.uk, or bob@host (no TLD) or x@y.z.'), ['ada.lovelace+pdf@example.co.uk']);
    assert.deepEqual(found('email', 'a.b@x.com, foo_john@example.com'), ['a.b@x.com', 'foo_john@example.com']);
    assert.deepEqual(found('email', 'Write to ..@example.com or -@example.com'), []);
    assert.deepEqual(
        found('email', 'Yazın: ayşe.yılmaz@örnek.com.tr, ÇAĞLAR@ŞİRKET.COM.TR; müller@bücher.de, иван@пример.рф, josé@correo.es.'),
        ['ayşe.yılmaz@örnek.com.tr', 'ÇAĞLAR@ŞİRKET.COM.TR', 'müller@bücher.de', 'иван@пример.рф', 'josé@correo.es']
    );
    assert.deepEqual(found('email', 'メールはtaro@example.jpまで、联系support@example.cn谢谢'), ['taro@example.jp', 'support@example.cn']);
    assert.deepEqual(found('email', 'ayşe@örnek, ş@ğ.ü, kişi@alan.123, a@b.c'), []);
});

test('credit cards need a valid checksum', () => {
    assert.deepEqual(
        found('credit-card', 'Visa 4111 1111 1111 1111, bad 4111 1111 1111 1112, amex 3782-822463-10005'),
        ['4111 1111 1111 1111', '3782-822463-10005']
    );
    for (const tail of ['12/26', '2026', '123', '12 26']) {
        assert.deepEqual(found('credit-card', `Card 4111 1111 1111 1111 ${tail}`), ['4111 1111 1111 1111'], `tail ${tail}`);
    }
    assert.deepEqual(found('credit-card', 'Card 3782-822463-10005 123'), ['3782-822463-10005']);
    assert.deepEqual(found('credit-card', 'Card 4111 1111 1111 1112 12/26'), []);
    assert.deepEqual(found('credit-card', 'IBAN 4111 1111 1111 1111 0000 0000'), []);
});

test('combined scan: email wins over UPI, amounts and voucher text untouched', () => {
    const text = 'Recd from ravi@hdfcbank.co.in via ravi@okicici, PAN ABCDE1234F, mob 9876543210, Rs. 125000.50 Vch 2024/0012';
    const out = replacePii(text, (v, p) => `<${p}>`);
    assert.equal(out, 'Recd from <email> via <upi-id>, PAN <pan>, mob <indian-mobile>, Rs. 125000.50 Vch 2024/0012');
    assert.equal(findPii('Sales A/c 1,25,000.00 Dr').length, 0);
});
