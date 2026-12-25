const value = process.env.VITE_API_URL;
if (
  !value ||
  !URL.canParse(value) ||
  new URL(value).protocol !== "https:" ||
  new URL(value).origin !== value
) {
  throw new Error(
    "Set VITE_API_URL to the public HTTPS API origin without a path, credentials or trailing slash.",
  );
}
