/** KEY-872: earlier versions wrote these words where a loan had no return date, in both languages. */
const OLD_NO_DATE = 'غير محدد';

/** A loan's return date as it is stored: a date, or empty. The screen chooses the words for "no date". */
export function loanReturnDate(value: string | null | undefined): string {
  const date = value?.trim() ?? '';
  return date === OLD_NO_DATE ? '' : date;
}
