const SAFE_ERROR_NAME = /^[A-Za-z][A-Za-z0-9]{0,39}$/;

export function safeErrorMetadata(error) {
  const name = typeof error?.name === "string" && SAFE_ERROR_NAME.test(error.name)
    ? error.name
    : "Error";
  const rawStatus = Number(error?.status ?? error?.statusCode);
  const status = Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599
    ? rawStatus
    : undefined;
  return Object.freeze({
    name,
    ...(status === undefined ? {} : { status }),
  });
}
