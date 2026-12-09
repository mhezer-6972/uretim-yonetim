import { pollGmailOrderInbox } from "../lib/gmail-order-import";

if (!(await pollGmailOrderInbox())) process.exitCode = 1;
