/**
 * How invitations key an email. Firebase Auth compares emails
 * case-insensitively; claimEmailInvitations (functions) normalizes the same way.
 */
export const normalizeInviteEmail = (email: string): string =>
  email.trim().toLowerCase();
