// Sign-up answers the same way for an address that already has an account. Better Auth does not know the
// defaults the admin and two-factor plugins give a new user, so its own stand-in shows `role: null` and tells
// the two cases apart.
export const syntheticUser = ({
  coreFields,
  additionalFields,
  id,
}: {
  coreFields: Record<string, unknown>;
  additionalFields: Record<string, unknown>;
  id: string;
}) => ({
  ...coreFields,
  role: "candidate",
  banned: false,
  banReason: null,
  banExpires: null,
  twoFactorEnabled: false,
  ...additionalFields,
  id,
});
