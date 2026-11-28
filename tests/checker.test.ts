import { describe, expect, it } from "vitest";
import { checkEnvironment } from "@/lib/checker";
import type { EnvTarget } from "@/lib/types";

const target1G: EnvTarget = {
  id: "1g",
  name: "SUPTEC 1G",
  shortName: "1G",
  baseUrl: "https://suptec.pje.tjes.jus.br/pje",
  loginUrl: "https://suptec.pje.tjes.jus.br/pje/login.seam",
};

const target2G: EnvTarget = {
  id: "2g",
  name: "SUPTEC 2G",
  shortName: "2G",
  baseUrl: "https://suptec.pje.tjes.jus.br/pje2g",
  loginUrl: "https://suptec.pje.tjes.jus.br/pje2g/login.seam",
};

describe("checkEnvironment", () => {
  it("classifica 503 no ALB como DOWN na camada PJE_ALB", async () => {
    const fakeFetch: typeof fetch = async () =>
      new Response(
        "<html><head><title>503 Service Temporarily Unavailable</title></head><body><h1>503 Service Temporarily Unavailable</h1></body></html>",
        { status: 503, headers: { "Content-Type": "text/html" } }
      );

    const res = await checkEnvironment(target1G, { fetchImpl: fakeFetch });
    expect(res.status).toBe("DOWN");
    expect(res.layer).toBe("PJE_ALB");
    expect(res.httpCode).toBe(503);
    expect(res.ssoHttpCode).toBeNull();
  });

  it("classifica fluxo 302 -> SSO 200 com login PJe como UP", async () => {
    let call = 0;
    const fakeFetch: typeof fetch = async () => {
      call += 1;
      if (call === 1) {
        return new Response(null, {
          status: 302,
          headers: {
            Location:
              "https://sso.stg.cloud.pje.jus.br/auth/realms/pje/protocol/openid-connect/auth?client_id=pje-tjes-2g-cloud",
          },
        });
      }
      return new Response(
        "<html><head><title>PJe - Processo Judicial Eletrônico</title></head><body><form id='kc-form-login'><input id='username' /></form></body></html>",
        { status: 200, headers: { "Content-Type": "text/html" } }
      );
    };

    const res = await checkEnvironment(target2G, { fetchImpl: fakeFetch });
    expect(res.status).toBe("UP");
    expect(res.layer).toBe("NONE");
    expect(res.httpCode).toBe(302);
    expect(res.ssoHttpCode).toBe(200);
  });

  it("detecta erro do Keycloak no SSO mesmo com HTTP 200", async () => {
    let call = 0;
    const fakeFetch: typeof fetch = async () => {
      call += 1;
      if (call === 1) {
        return new Response(null, {
          status: 302,
          headers: {
            Location:
              "https://sso.stg.cloud.pje.jus.br/auth/realms/pje/protocol/openid-connect/auth",
          },
        });
      }
      return new Response(
        "<html><body><h1>We are sorry...</h1><p>Invalid parameter: redirect_uri</p></body></html>",
        { status: 200 }
      );
    };

    const res = await checkEnvironment(target2G, { fetchImpl: fakeFetch });
    expect(res.status).toBe("DOWN");
    expect(res.layer).toBe("SSO");
  });

  it("evita falso positivo quando recebe apenas meta refresh estático", async () => {
    const fakeFetch: typeof fetch = async () =>
      new Response(
        '<html><head><meta http-equiv="Refresh" content="0; URL=login.seam"></head></html>',
        { status: 200 }
      );

    const res = await checkEnvironment(target2G, { fetchImpl: fakeFetch });
    expect(res.status).toBe("DOWN");
    expect(res.layer).toBe("PJE_ALB");
  });

  it("classifica timeout de rede como DOWN na camada NETWORK", async () => {
    const fakeFetch: typeof fetch = async () => {
      const err = new Error("The operation timed out");
      err.name = "TimeoutError";
      throw err;
    };

    const res = await checkEnvironment(target1G, {
      fetchImpl: fakeFetch,
      timeoutMs: 8000,
    });
    expect(res.status).toBe("DOWN");
    expect(res.layer).toBe("NETWORK");
    expect(res.reason).toContain("Timeout");
  });

  it("classifica resposta válida lenta como DEGRADED", async () => {
    const fakeFetch: typeof fetch = async () =>
      new Response(
        "<html><body>PJe - Processo Judicial Eletrônico <input type='password' /></body></html>",
        { status: 200 }
      );

    const res = await checkEnvironment(target1G, {
      fetchImpl: fakeFetch,
      degradedLatencyMs: -1, // força qualquer latência >= 0 ser considerada lenta
    });
    expect(res.status).toBe("DEGRADED");
    expect(res.layer).toBe("NONE");
  });
});
