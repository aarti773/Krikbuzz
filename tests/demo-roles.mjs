import assert from "node:assert/strict";

// Keep evaluation credentials on loopback, including on redirects.
async function post(path, options = {}) {
  return fetch("http://127.0.0.1:4000/api/" + path, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    ...options,
  });
}

const route = "matches/demo/simulate";
assert.equal((await post(route)).status, 401);
console.log("Signed out: 401");
for (const role of ["fan", "admin"]) {
  const login = await post("auth/login", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: role + "@example.test",
      password: "local-demo-" + role,
    }),
  });
  assert.equal(login.status, 200, "Start npm run demo before checking roles");
  const { user, token } = await login.json();
  assert.equal(user.role, role);
  const response = await post(route, {
    headers: { Authorization: "Bearer " + token },
  });
  assert.equal(response.status, role === "admin" ? 200 : 403);
  if (role === "admin") {
    const result = await response.json();
    assert.equal(result.matchId, "demo");
    assert(Number.isFinite(Date.parse(result.nextAt)));
  }
  console.log(role + ": " + response.status);
}
