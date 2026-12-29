// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import PrivacyPage, { metadata } from "../src/app/privacy/page";

const DISCLOSURE =
  "Reads this page's link, title and job details when you open Talaan, and sends the link to your Talaan account to check for duplicates. Nothing is saved until you press Save.";

describe("privacy page", () => {
  it("makes no request, so it loads while the API sleeps (no server gate)", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    try {
      render(<PrivacyPage />);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("names who runs Talaan, how to reach them and when it was last updated", () => {
    render(<PrivacyPage />);
    expect(metadata.title).toBe("Privacy");
    expect(screen.getByRole("heading", { level: 1, name: "Privacy" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "pcmnepomuceno@gmail.com" }).getAttribute("href")).toBe(
      "mailto:pcmnepomuceno@gmail.com",
    );
    expect(document.body.textContent).toContain("Prince Czedrick Nepomuceno");
    expect(screen.getByText("Last updated 29 December 2026")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to Talaan" }).getAttribute("href")).toBe("/");
  });

  it("says the operator can see the database", () => {
    render(<PrivacyPage />);
    expect(
      screen.getByText(
        "As the operator I have access to the database and can see what is stored. I only look at it to run or fix the service.",
      ),
    ).toBeTruthy();
  });

  it("names Google Forms and says what the feedback form collects", () => {
    render(<PrivacyPage />);
    expect(
      screen.getByText(
        "The feedback form is a Google Form. I don't ask for personal details in it, and it collects no email address automatically. Whatever you type in the box is stored by Google and seen by me. Add a contact only if you want a reply, and never put passwords or other secrets in it. Responses stay in Google Forms until I delete them. The form is anonymous, so I can't tell which response is yours; if you want something removed, email me what you wrote and roughly when.",
      ),
    ).toBeTruthy();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toContain(
      "Google Forms hosts the feedback form linked from Account.",
    );
  });

  it("describes password reset links: what is stored, for how long, and what using one does", () => {
    render(<PrivacyPage />);
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toContain(
      "Password reset links: a hash of the link's token, which account it is for and which admin made it, and when it was created, expires and was used.",
    );
    expect(items).toContain(
      "Attempt limits: records of attempts to sign up, log in, delete an account, create an invite, create a password reset link, reset a password, request an invite, check a request, export your data, import applications, preview or restore a backup, create an access token or use one. A record has a time and one of these: the IP address in plain text (an IPv6 address is cut to its /64 network), a one-way hash of the email address, the account number, or the token number.",
    );
    expect(items).toContain(
      "A cleanup scheduled to run daily deletes attempt limit records older than 7 days, expired sessions, and used or expired password reset links created more than 7 days ago.",
    );
    expect(items).toContain(
      "What stays: the invite code record, still marked as used, with my note but no longer linked to your account; and attempt limit records not removed above, such as those with an IP address, an account number or a token number. These include records of exporting your data, importing applications, previewing or restoring a backup, creating an access token and using one. Failed token use and token creation are also recorded by IP address. Deleting your account does not remove them. The daily cleanup removes them after 7 days. Entries in server and host logs also remain until they are discarded.",
    );
    expect(items).toContain(
      "To delete your account, go to Account and choose Delete account. This permanently removes your account, applications, interviews, sessions, password reset links, access tokens and suggestions, and the attempt limit records for your email address and your account deletion attempts.",
    );
    expect(
      screen.getByText(
        "I can create a password reset link for any account. I only do this when the account's owner asks me to. Using a link changes the password and signs the account out of every device. I cannot see your password. An unused link has no effect on your account.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Last updated 29 December 2026")).toBeTruthy();
  });

  it("describes invite requests: what is stored, who sees it, for how long, and that no email is sent", () => {
    render(<PrivacyPage />);
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toContain(
      "Invite requests: the contact details you typed (an email, a social handle or anything else), why you want access, the status, a hash of your status link's token, when you asked, when it was decided and when the code was first shown, which invite was made, and the invite code itself, in plain text, until the invite is used, expires or is revoked; the daily cleanup then removes it.",
    );
    expect(items).toContain(
      "The same cleanup deletes invite requests created more than 30 days ago. The one exception is a request whose invite is still unused and has not expired; the cleanup keeps it until it finds the invite used, expired or revoked.",
    );
    expect(screen.getByText("If you request an invite, I see your request on my admin page. Talaan sends no email, so you check the answer with your status link.")).toBeTruthy();
    expect(screen.getByText("Apart from the rate-limit records already described on this page, nothing is stored about visitors who do not submit.")).toBeTruthy();
    expect(items).toContain(
      "Session tokens and invite codes are stored as hashes. The one exception is a code made for an invite request, which is kept in plain text until it is used, expires or is revoked, and is then removed by the daily cleanup.",
    );
  });

  it("tells signed-in users they can export their data and that nothing goes to AI providers", () => {
    render(<PrivacyPage />);
    expect(
      screen.getByText(
        "Signed in, you can export your own data from Account at any time. Talaan sends nothing to AI providers; if you paste the export into one, that is your choice.",
      ),
    ).toBeTruthy();
  });

  it("says what an import sends and stores, without claiming more", () => {
    render(<PrivacyPage />);
    expect(
      screen.getByText(
        "When you import a CSV, the preview sends only company, job title and link to check for duplicates. An import stores only the rows you tick.",
      ),
    ).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/never sent|never kept/i);
  });

  it("says choosing a backup uploads the whole file before anything is restored", () => {
    render(<PrivacyPage />);
    expect(
      screen.getByText(
        "When you choose a backup file to restore, the whole file is sent to my server at once to work out the preview, including any salaries, contact emails, remarks and interview notes in it. The preview stores nothing from the file. If you then press Restore, the file is sent again, and the applications you don't have yet are stored with their interviews. The file itself is not kept.",
      ),
    ).toBeTruthy();
  });

  it("repeats the popup disclosure and says how the extension signs in", () => {
    render(<PrivacyPage />);
    expect(screen.getByText(DISCLOSURE)).toBeTruthy();
    expect(document.body.textContent).toContain(
      "It signs in with your existing Talaan session cookie and stores nothing of its own.",
    );
  });

  it("describes access tokens: stored as a hash, what is recorded, and when they are removed", () => {
    render(<PrivacyPage />);
    expect(
      screen.getByText(
        "You can create access tokens in Account so a script of yours can use Talaan without your password. The token itself is never stored. What is stored is a hash of it, its last 4 characters, its name, what it can do, and when it was created, expires, was last used and was revoked. Tokens are removed with your account, and the daily cleanup deletes a token 30 days after it expired or was revoked.",
      ),
    ).toBeTruthy();
  });

  it("says token clients can skip Vercel and which IP address is recorded for them", () => {
    render(<PrivacyPage />);
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toContain(
      "Vercel hosts the website and passes requests, with your IP address, to my server. A request made with an access token can go straight to my server without passing through Vercel; the IP address recorded is then the one my server sees on that connection.",
    );
  });

  it("says the daily cleanup removes access tokens, their attempt limit records and suggestions", () => {
    render(<PrivacyPage />);
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toContain(
      "The same cleanup deletes access tokens 30 days after they expired or were revoked. Attempt limit records from using or creating tokens are removed with the others after 7 days.",
    );
    expect(items).toContain(
      "The same cleanup deletes pending suggestions 60 days after they arrive, and accepted or dismissed ones 90 days after you accept or dismiss them.",
    );
  });

  it("describes suggestions: what is stored, that Talaan never reads email, and when they are removed", () => {
    render(<PrivacyPage />);
    expect(
      screen.getByText(
        "If your own email script or bot sends suggestions to your Inbox, each one stores only the company, job title, proposed status, date, job link (and a hash of it), source, a short rule label and the sender's domain, plus a hash of the script's key for the message (so a repeat is dropped), the type and state, which of your applications it matches, and when it arrived and was accepted or dismissed. It never stores the email's subject, body or sender address. Talaan itself never reads your email. The daily cleanup deletes pending suggestions 60 days after they arrive, and accepted or dismissed ones 90 days after you accept or dismiss them (kept that long so the same one doesn't come back). Suggestions are removed with your account.",
      ),
    ).toBeTruthy();
  });
});
