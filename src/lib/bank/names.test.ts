import { describe, expect, it } from 'vitest';
import { bankAccountName, displayAccountName, shortInstitution } from './names';

describe('account names people can read', () => {
  it('a card named after its holder becomes the bank and its last four', () => {
    expect(displayAccountName('American Express (Canada) ISHPREET BAL -81008', 'American Express (Canada)', null)).toBe('Amex ••1008');
    expect(displayAccountName('American Express (Canada) ISHPREET BAL -81008', 'American Express (Canada)', '1008')).toBe('Amex ••1008');
  });
  it('uses the product name when the bank gives one', () => {
    expect(bankAccountName({ institution: 'American Express (Canada)', name: 'ISHPREET BAL -81008', official: 'Cobalt Card', mask: '1008' })).toBe('Amex Cobalt Card ••1008');
  });
  it('leaves ordinary names alone', () => {
    expect(bankAccountName({ institution: 'First Platypus Bank', name: 'Chequing', mask: '0000' })).toBe('First Platypus Bank Chequing');
    expect(displayAccountName('EQ Bank Ishpreet', 'EQ Bank', null)).toBe('EQ Bank Ishpreet');
    expect(displayAccountName('Everyday account', null, null)).toBe('Everyday account');
  });
  it('knows the big banks by their short names', () => {
    expect(shortInstitution('Canadian Imperial Bank of Commerce')).toBe('CIBC');
    expect(shortInstitution('Tangerine Bank')).toBe('Tangerine Bank');
  });
});
