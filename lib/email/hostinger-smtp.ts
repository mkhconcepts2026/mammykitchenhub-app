import tls, { type TLSSocket } from "node:tls";

type SmtpWaiter = {
  resolve: (value: string) => void;
  reject: (reason: Error) => void;
};

class SmtpSession {
  private buffer = "";
  private lines: string[] = [];
  private responses: string[] = [];
  private waiters: SmtpWaiter[] = [];
  private failure: Error | null = null;

  constructor(private readonly socket: TLSSocket) {
    socket.on("data", (chunk: Buffer) => {
      this.buffer += chunk.toString("utf8");
      let newline = this.buffer.indexOf("\n");
      while (newline >= 0) {
        const line = this.buffer.slice(0, newline).replace(/\r$/, "");
        this.buffer = this.buffer.slice(newline + 1);
        this.lines.push(line);

        // SMTP multiline replies end with a three-digit code followed by a space.
        if (/^\d{3} /.test(line)) {
          const response = this.lines.join("\n");
          this.lines = [];
          const waiter = this.waiters.shift();
          if (waiter) waiter.resolve(response);
          else this.responses.push(response);
        }
        newline = this.buffer.indexOf("\n");
      }
    });

    socket.on("error", (error: Error) => this.fail(error));
    socket.on("close", () => this.fail(new Error("SMTP connection closed")));
  }

  private fail(error: Error) {
    this.failure = error;
    while (this.waiters.length) {
      this.waiters.shift()?.reject(error);
    }
  }

  readResponse(): Promise<string> {
    if (this.responses.length) return Promise.resolve(this.responses.shift() as string);
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => this.waiters.push({ resolve, reject }));
  }

  async expect(codes: number[]) {
    const response = await this.readResponse();
    const code = Number(response.slice(0, 3));
    if (!codes.includes(code)) {
      throw new Error("SMTP server rejected the request with response " + code);
    }
    return response;
  }

  async command(command: string, codes: number[]) {
    this.socket.write(command + "\r\n");
    return this.expect(codes);
  }
}

function requiredEnv(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error("Missing email configuration: " + name);
  return value;
}

function encodeHeader(value: string) {
  return "=?UTF-8?B?" + Buffer.from(value, "utf8").toString("base64") + "?=";
}

export async function sendRiderSignupOtpEmail(to: string, otp: string) {
  const host = requiredEnv("HOSTINGER_SMTP_HOST");
  const port = Number(requiredEnv("HOSTINGER_SMTP_PORT"));
  const username = requiredEnv("HOSTINGER_SMTP_USER");
  const password = requiredEnv("HOSTINGER_SMTP_PASSWORD");

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Invalid Hostinger SMTP port.");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    throw new Error("Invalid recipient email.");
  }

  const socket = tls.connect({ host, port, servername: host });
  socket.setTimeout(15000, () => socket.destroy(new Error("SMTP connection timed out")));
  const session = new SmtpSession(socket);

  const connected = new Promise<void>((resolve, reject) => {
    socket.once("secureConnect", () => resolve());
    socket.once("error", reject);
  });

  try {
    await connected;
    await session.expect([220]);
    await session.command("EHLO mammykitchenhub.com", [250]);
    await session.command("AUTH LOGIN", [334]);
    await session.command(Buffer.from(username, "utf8").toString("base64"), [334]);
    await session.command(Buffer.from(password, "utf8").toString("base64"), [235]);
    await session.command("MAIL FROM:<" + username + ">", [250]);
    await session.command("RCPT TO:<" + to + ">", [250, 251]);
    await session.command("DATA", [354]);

    const html = [
      "<!doctype html><html><body style=\"margin:0;background:#f4f6fa;font-family:Arial,sans-serif;color:#0f172a;padding:32px 12px\">",
      "<div style=\"max-width:520px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:18px;padding:30px\">",
      "<div style=\"font-size:12px;font-weight:800;letter-spacing:2px;color:#f97316\">MAMMY KITCHEN HUB</div>",
      "<h1 style=\"font-size:24px;margin:18px 0 8px\">Verify your email</h1>",
      "<p style=\"font-size:15px;line-height:1.6;color:#475569\">Enter this six-digit code on the MKH Rider registration page to verify your email and continue your onboarding.</p>",
      "<div style=\"margin:26px 0;padding:18px;text-align:center;background:#fff8e9;border:1px solid #f1d58a;border-radius:14px\">",
      "<span style=\"font-size:34px;font-weight:800;letter-spacing:9px;color:#0f172a\">" + otp + "</span>",
      "</div>",
      "<p style=\"font-size:13px;line-height:1.6;color:#64748b\">This code expires in 10 minutes and can only be used once. Do not share it with anyone.</p>",
      "<p style=\"font-size:13px;color:#64748b\">If you did not start an MKH Rider registration, you can ignore this email.</p>",
      "<p style=\"margin-top:26px;font-size:12px;color:#94a3b8\">GOOD FOOD. GREAT EXPERIENCE.</p>",
      "</div></body></html>"
    ].join("");

    const body = Buffer.from(html, "utf8").toString("base64").match(/.{1,76}/g)?.join("\r\n") ?? "";
    const message = [
      "From: Mammy Kitchen Hub <" + username + ">",
      "To: <" + to + ">",
      "Subject: " + encodeHeader("Your MKH Rider verification code"),
      "MIME-Version: 1.0",
      "Content-Type: text/html; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      body
    ].join("\r\n").replace(/^\./gm, "..");

    socket.write(message + "\r\n.\r\n");
    await session.expect([250]);
    await session.command("QUIT", [221]);
  } finally {
    socket.end();
  }
}
