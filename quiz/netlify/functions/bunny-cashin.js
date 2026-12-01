exports.handler = async function (event) {
  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      headers: { Allow: "POST", "Content-Type": "application/json" },
      body: JSON.stringify({ error: "Método não permitido." }),
    };
  }

  const apiKey = process.env.BUNNY_API_KEY;
  if (!apiKey) {
    console.error("[Bunny Pagamentos] BUNNY_API_KEY não configurada.");
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "Integração PIX não configurada." }),
    };
  }

  let payload;
  try {
    payload = JSON.parse(event.body || "{}");
  } catch {
    return {
      statusCode: 400,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "Corpo da requisição inválido." }),
    };
  }

  const { nome, cpf, valor, device } = payload;
  const cpfDigits = typeof cpf === "string" ? cpf.replace(/\D/g, "") : "";
  const deviceValue = ["android", "ios", "web"].includes(device) ? device : "web";

  if (typeof nome !== "string" || nome.trim().length < 3) {
    return {
      statusCode: 400,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "Nome inválido." }),
    };
  }
  if (!/^\d+$/.test(cpfDigits) || cpfDigits.length !== 11) {
    return {
      statusCode: 400,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "CPF inválido." }),
    };
  }
  if (typeof valor !== "number" || !Number.isFinite(valor) || valor <= 0) {
    return {
      statusCode: 400,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "Valor inválido." }),
    };
  }

  const body = {
    nome: nome.trim(),
    cpf: cpfDigits,
    valor,
    device: deviceValue,
  };

  if (process.env.BUNNY_POSTBACK_URL) {
    const postback = process.env.BUNNY_POSTBACK_URL;
    if (!/^https:\/\/.+/.test(postback)) {
      console.error("[Bunny Pagamentos] BUNNY_POSTBACK_URL deve usar HTTPS.");
      return {
        statusCode: 500,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ error: "URL de postback inválida." }),
      };
    }
    body.postback = postback;
  }

  try {
    const upstream = await fetch("https://app.bunnypagamentos.com/api/v1/cashin", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Apikey: apiKey,
      },
      body: JSON.stringify(body),
    });

    const text = await upstream.text();
    let data;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      console.error("[Bunny Pagamentos] Resposta inválida da API.", {
        status: upstream.status,
        body: text.slice(0, 500),
      });
      return {
        statusCode: 502,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ error: "Resposta inválida da Bunny Pagamentos." }),
      };
    }

    if (!upstream.ok) {
      console.error("[Bunny Pagamentos] Falha na criação da cobrança.", {
        status: upstream.status,
        body: data,
      });
      return {
        statusCode: upstream.status,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          error: data.error || data.message || "Não foi possível gerar o PIX.",
        }),
      };
    }

    if (!data.id || !data.pix || typeof data.value !== "number") {
      console.error("[Bunny Pagamentos] Resposta incompleta da API.", data);
      return {
        statusCode: 502,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ error: "Resposta incompleta da Bunny Pagamentos." }),
      };
    }

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: data.id,
        pix: data.pix,
        value: data.value,
        status: data.status,
        acquirer_used: data.acquirer_used,
      }),
    };
  } catch (error) {
    console.error("[Bunny Pagamentos] Erro de comunicação.", error);
    return {
      statusCode: 502,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "Não foi possível comunicar com a Bunny Pagamentos." }),
    };
  }
};
