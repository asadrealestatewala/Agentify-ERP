// How a currency is written out in words on agreements and deeds ("Rupees Six Million ... only").
export const CURRENCY_WORDS = { PKR: 'Rupees', INR: 'Rupees', AED: 'Dirhams', USD: 'Dollars', CAD: 'Dollars', GBP: 'Pounds', EUR: 'Euros', SAR: 'Riyals' };
export const currencyWord = (code) => CURRENCY_WORDS[code] || code;
