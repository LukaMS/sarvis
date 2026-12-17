// The public contact address (P7.12, owner 2026-12-17): corrections, disputes and help all go here.
// It is shown publicly; the owner reads it.
export const CONTACT_EMAIL = 'sarvishelp@gmail.com';

/** A mailto: link to the contact address, with an optional subject. */
export function contactMailto(subject?: string): string {
  return subject
    ? `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}`
    : `mailto:${CONTACT_EMAIL}`;
}

/** The subject line for a correction to one company's rating. */
export function correctionSubject(companyName: string): string {
  return `Rating correction: ${companyName}`;
}
