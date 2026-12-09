import { Router, type IRouter } from "express";
import {
  SubmitDemoRequestResponse,
  SubmitDemoRequestBody,
} from "@workspace/api-zod";
import { sendDemoRequestEmail } from "../lib/demo-request-email";

const router: IRouter = Router();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

router.post("/public/demo-requests", async (req, res): Promise<void> => {
  const parsed = SubmitDemoRequestBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  // A filled hidden field is treated as successful to avoid exposing the spam check.
  if (parsed.data.website?.trim()) {
    res.json(SubmitDemoRequestResponse.parse({ accepted: true }));
    return;
  }

  const recipient = process.env.DEMO_REQUEST_RECIPIENT?.trim();
  if (!recipient || !emailPattern.test(recipient)) {
    req.log.error("Demo request recipient is missing or invalid");
    res.status(503).json({ error: "E-posta gönderimi şu anda yapılandırılamıyor." });
    return;
  }

  try {
    await sendDemoRequestEmail(parsed.data, recipient);
    res.json(SubmitDemoRequestResponse.parse({ accepted: true }));
  } catch (error) {
    req.log.error({ err: error }, "Failed to send demo request email");
    res.status(503).json({ error: "Talebiniz şu anda iletilemedi. Lütfen tekrar deneyin." });
  }
});

export default router;
