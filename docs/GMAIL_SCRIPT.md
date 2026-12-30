# Set up the Gmail script

This script finds job application emails in your Gmail and puts them in your Talaan inbox as suggestions. You accept or dismiss each one. Nothing changes in your applications until you do.

It runs inside your own Google account, about once an hour. Talaan never gets access to your Gmail. You can stop it at any time.

You need a Talaan account, a Gmail account, a computer and about 15 minutes.

## What it reads, and what it sends

### What it reads

It only opens emails that match a search:

- the subject has one of these words: application, applying, applied, interview, candidacy, exam, assessment; or
- the sender is any address on `jobstreet.com`, `jobstreet.com.ph` or `kalibrr.com`, or is LinkedIn's `jobs-noreply@linkedin.com` or Indeed's `indeedapply@indeed.com`.

The one exception is `talaanShowText`, which opens the single email you name (see [Look at one email](#look-at-one-email)).

It skips mail you sent and JobStreet's notices (someone viewed your application, a job closed, new activity, job alerts, saved searches), and it never opens attachments. The first time, it looks back 30 days. After that it looks back at least 3 days, further if it has not finished for a while, and never more than 60 days.

### What it sends to Talaan

One suggestion per matching email, with only these fields:

| Field | What it holds |
| --- | --- |
| `type` | A new application, or a status change |
| `company` | The company name taken from the email, or guessed from the sender's web domain |
| `job_title` | The job title, or "Role not stated" |
| `proposed_status` | Applied, screening, interviewing or rejected |
| `event_date` | The date of the email, in Manila time |
| `job_url` | A link to the job, only when it is a LinkedIn or JobStreet job page |
| `source` | Always `gmail_script` |
| `source_key` | Gmail's ID for the email plus the name of the rule that matched, so the same email is not added twice |
| `rule_label` | Which kind of email it looked like, with "(check)" when you should look closely |
| `from_domain` | The part of the sender's address after the `@` |

Your Talaan token goes with the request, so Talaan knows the suggestions are yours.

### What it never sends

The subject line, the text of the email, the sender's full address or display name, who else received it, attachments, and your Gmail password.

The company and job title are cut out of the subject or the text, so now and then an extra word can come with them. See [Limits](#limits).

### What it can do in your Gmail

It adds labels. It has no code that sends, deletes, forwards or moves mail to Trash or Spam. Google's permission is broader than that: the screen will say the script can read, compose and send email. Only paste code you got from this repository.

## 1. Create a token in Talaan

1. In Talaan, open **Account** and find **Access tokens**.
2. Under **Create a token**, give it a name such as "Gmail script".
3. Tick **Add suggestions to my inbox**, and nothing else.
4. Choose how long it lasts, type your password and select **Create token**.
5. Select **Copy token**. It is shown only once. Keep the page open until you have pasted it in step 3.

Treat the token like a password. Do not email it or paste it anywhere else.

## 2. Make the Apps Script project

You will paste two files from this repository:

- [`gmail-script/appsscript.json`](../gmail-script/appsscript.json), the settings and permissions
- [`gmail-script/Talaan.gs`](../gmail-script/Talaan.gs), the script itself

On GitHub, open each file and use the copy button at the top of the file.

1. Go to [script.google.com](https://script.google.com), signed in to the Gmail account you apply with, and select **New project**.
2. Name the project "Talaan".
3. Open **Project Settings** (the gear icon) and tick **Show "appsscript.json" manifest file in editor**.
4. Go back to the **Editor**. Open `appsscript.json`, delete everything in it and paste the repository's `appsscript.json`.
5. Open `Code.gs`, delete everything in it and paste the whole of `Talaan.gs`.
6. Save.

## 3. Add your token

1. Open **Project Settings** again and scroll to **Script Properties**.
2. Add a property named `TALAAN_TOKEN` and paste your token as its value.
3. Save.

## 4. Do a dry run first

A dry run reads your mail and shows what it would send. It does not contact Talaan, add labels or save anything.

1. In the editor, choose **talaanDryRun** in the function list at the top and select **Run**.
2. Google asks you to authorize the script. Choose your account.
3. Google warns you because this is your own private script and Google has not reviewed it. The screen comes in one of two forms:
   - A page headed "Google hasn't verified this app". Select **Advanced**, then **Go to Talaan (unsafe)**.
   - A page with the same warning and a **Continue** button. Select **Continue**.
4. If Google shows a list of permissions with tick boxes, tick all of them and continue.
5. Read the log at the bottom of the editor.

Each line that starts with "Would post" is one suggestion, with the labels the email would get. Check that the company and job title look right and are readable.

Each line that starts with "Skipped" is an email that looked like a job email but had no usable company or title. The line shows Gmail's ID for it, the part of the sender's address after the `@`, and the name of the rule that matched. Only the dry run prints these lines.

The dry run also prints a line that starts with "not_job by from_domain". It counts the emails that were not job emails by the part of the sender's address after the `@`, for the ten most frequent. A sender without a usable one counts as `unknown`.

The last line is the summary. It looks like this:

```text
Summary: read 42, unreadable 0, body format string. {"read":42,"results":{"would_post":5},"skipped":{"not_job":35,"no_title":2},"stopped":null}
```

- **read**: emails the script opened and understood well enough to judge.
- **unreadable**: emails it could not open, even after trying again. This should be 0 or close to it.
- **body format**: how Gmail handed over the email text. `string` and `bytes` are both fine. `none` means no email text was seen, which is expected only when nothing matched the search.
- **would_post**: suggestions it would send.
- **not_job**: not a job application email.
- **no_company** and **no_title**: looked like a job email, but the company or the title was missing, so nothing is sent.
- **read_error**: the same count as unreadable.
- **server_error**: one email that Gmail kept answering with a server error. It is skipped, and is not counted as unreadable.
- **stopped**: `null` means it got to the end. `time budget` means there was more than one run can read; the real script continues the next hour.

If most emails are unreadable, stop here and do not go on to the next step.

### Check older mail

**talaanDryRunOlder** is the same dry run over mail 30 to 60 days old, to see how the rules handle emails the first dry run does not reach. It also sends, labels and saves nothing. The real script does not go back that far on its first run, so these suggestions are not sent later. If it stops with `time budget`, running it again starts from the same newest emails; it does not continue.

## 5. Turn it on

1. Choose **talaanSetup** in the function list and select **Run**.
2. The log shows your token's name. The script then creates the Gmail labels and a trigger that runs it every hour.
3. **Turn on failure emails.** The script cannot do this for you:
   - Open **Triggers** (the clock icon).
   - Edit the `talaanRun` trigger (the pencil icon).
   - Set **Failure notification settings** to **Notify me immediately**.
   - Save.

To run it right away instead of waiting, choose **talaanRun** and select **Run**. Then open your Talaan inbox.

## The labels

| Label | Color | Meaning |
| --- | --- | --- |
| `Talaan/Applied` | Blue | Looks like an application confirmation |
| `Talaan/Interview` | Green | Looks like an interview invitation |
| `Talaan/Rejected` | Red | Looks like a rejection |
| `Talaan/Review` | Orange | Added on top when you should check the suggestion |

`talaanSetup` sets the color only when it creates a label. A label you already have keeps its color, and you can change any of them in Gmail.

An exam or assessment invitation has no label of its own, so it gets only `Talaan/Review`.

A label is the script's guess, not your application's status. It is added after Talaan has the suggestion, to the whole conversation. Every hour the script checks the last few days again; Talaan ignores the repeats, but the script labels those conversations again. So a label you remove can come back while the email is still in that window, and conversations whose suggestion you dismissed are labelled too. If you delete one of the labels, the script carries on without it; run `talaanSetup` to create it again.

A suggestion titled "Role not stated" asks you to choose which application it belongs to.

## What the script remembers

You add one script property yourself:

- `TALAAN_TOKEN`: your token.

To look at one email you also add `DEBUG_MESSAGE_ID`, and delete it afterwards.

The script keeps three more. You do not need to touch them.

- `TALAAN_LAST_COMPLETE`: when the last finished pass over your mail started.
- `TALAAN_RESUME_BEFORE`: where to continue when a pass did not fit in one run.
- `TALAAN_CHAIN_STARTED`: when that longer pass began.

Deleting those three makes the next run look back 30 days again.

## When something goes wrong

The log of each run is under **Executions** in Apps Script.

**Google emails you that the script failed, and the log says "Talaan refused the token (401)".** Your token has expired or was revoked. Create a new token in Talaan, replace the value of `TALAAN_TOKEN`, and run `talaanSetup` to check it. The script notices only when it has something to send, so the email can arrive some time after the token expires. A new token picks up where the old one stopped, up to 60 days back.

**"Stopping: inbox full."** Talaan holds at most 200 suggestions waiting for you. Accept or dismiss some. The script continues on a later run.

**"Another run is in progress; skipping."** Two runs started close together. Nothing is wrong.

**"Stopping: no response" or "Stopping: HTTP 503".** Talaan did not answer, even after a second try. The server can be slow to wake up. The next hourly run tries again. If `talaanSetup` stops with a message like this, run it again after a minute.

**"Stopping: HTTP 429".** Either Talaan's hourly limit on requests was reached, or the free host answered for a sleeping server: Render itself can answer a hibernating service with its own "too many requests". The script calls Render directly (the host in `TALAAN_API` in `config.js`, not the website), and that answer was only seen through the website, so a sleeping server is a possible cause, not a certain one. The log shows only the number, so it cannot tell the two apart. The next hourly run tries again by itself. If it repeats, open `/api/v1/health` on the `TALAAN_API` host once in a browser to wake the server. Run `talaanSetup` again only if setup is what failed.

**"Stopping: too many unreadable messages."** Either none of the emails this run tried could be opened, or it tried at least 8 and more than a quarter could not be opened. That is often a temporary Gmail problem. The script sends what it did read, saves nothing about its position, and tries again next hour.

**"Could not read message ..."** One email could not be opened. The line gives Gmail's ID for it and a reason:

- `rate_limit`: Gmail was asked too much, too fast.
- `server_error`: Gmail had a problem of its own with it.
- `not_found`: the email is gone, for example deleted during the run.
- `decode_error`: the text could not be decoded. The line names only the type of that part, such as `text/html`.
- `other`: anything else.

When Gmail itself refused to hand over the email, the line also quotes the first 100 characters of Gmail's error.

The script reads at most about 85 emails a minute, to stay within Gmail's limit, so one run reads a few hundred at most. After a rate limit or a Gmail server error, the script waits 1, 2 and then 4 seconds before trying that email again. If the run's time ends while it is waiting, it stops with `time budget` and does not count that email as unreadable.

**"Stopping: Gmail rate limit." or "Stopping: Gmail server error."** Gmail was still refusing after those three waits. For a server error, the first such email is only skipped, and a second one in the same run stops it. The script then stops reading and sends what it did read. After a rate limit it saves where it got to, and the next hour carries on from there; a long first read takes several hours this way. After a server error it saves nothing and reads the same mail again next hour.

**"Rejected items: ..."** Talaan refused some suggestions and the log names the fields. Those emails are not labelled.

**"Authorization is required".** Run `talaanSetup` again and approve the permissions.

**"TALAAN_TOKEN is not set".** Repeat step 3.

## Look at one email

When an email was skipped or read wrongly, `talaanShowText` shows what the script reads in it. The script reads the plain text version of an email; when that names no company or job title, it also looks in the formatted (HTML) version, which this does not show. It only runs when you start it, and it does not contact Talaan, add labels or save anything. It does not need your token.

1. Take the message ID from a dry run or execution log line: the part after "Skipped" in `Skipped <id>: ...`, or after "Could not read message". The ID in the address bar of Gmail on the web is **not** the same one and does not work.
2. In **Project Settings**, under **Script Properties**, add `DEBUG_MESSAGE_ID` with that ID as its value, and save.
3. In the editor, choose **talaanShowText** and select **Run**.
4. Delete the `DEBUG_MESSAGE_ID` property when you are done.

The log shows which part of the email was used (`text/plain` or `text/html`), its first 40 non-empty lines, whether those lines have a link, and whether the HTML version has a link behind any of its text or buttons.

> **Warning: this output is the content of your email.** It can hold names, addresses, phone numbers and links that sign you in. Replace all of them with made-up ones before you share any of it, in a GitHub issue or anywhere else.

## Stop using it

1. In Apps Script, open **Triggers** and delete the `talaanRun` trigger.
2. In Talaan, open **Account**, **Access tokens**, and revoke the token.
3. Optional: delete the Apps Script project, remove its access under your Google Account's third-party connections, and delete the `Talaan/` labels.

## Updating the script

Paste the new `Talaan.gs` over the old code and save. Your token, labels and trigger stay. If `appsscript.json` changed too, paste it and run `talaanSetup` again.

## Google's limits

Apps Script has daily limits on how many emails it can read, how many requests it can make and how long triggers can run. One run is cut off after 6 minutes; the script stops itself before that and continues the next hour. Current numbers are on [Google's quotas page](https://developers.google.com/apps-script/guides/services/quotas).

## Which emails it knows

| From | Understood specifically |
| --- | --- |
| LinkedIn | Application sent, rejection |
| JobStreet | Application submitted |
| Indeed | Application submitted |
| Kalibrr | Application sent |

Everything else, including interview and exam invitations and emails straight from employers, is read by general English wording and always marked for review.

## Limits

The script uses plain rules, not understanding. These are the known limits.

**Names and titles**

- A person's name written right after a company or job title, with no punctuation between them, is sent along with it. In a JobStreet email this includes a name that starts the next line if no period follows the company, or a word that starts the next sentence on the same line if the company ends in an abbreviation such as "Inc.".
- Two names joined by "and" are cut at "and" when the sentence goes on after them, so "Johnson and Johnson will call you" arrives as "Johnson". Ordinary words such as "has" or "was" count too: "Your application to Johnson and Johnson has been closed" also gives "Johnson".
- A job title inside a sentence is not sent when it holds a word such as "with", "about" or "you", because it is probably not a title. Nor is any title with a phone number in it, or with another run of seven or more digits, such as "Engineer - JR0012345" or "Tester 25000-30000". An ID in brackets, or pay after a currency code, is cut off and the title is kept. Without a title, the suggestion says "Role not stated", or a confirmation is ignored.
- A job title is cut or missed at an abbreviation the script does not know, such as "Admin." or "Tech.": "Admin. Assistant" arrives as "Admin". It knows "Sr.", "Jr.", "Asst.", "Assoc.", "Engr.", "Mgr." and "Exec.".
- The company is not read from "interview for the Tester position with Examplia Labs", because a person's name often stands there. If nothing else in the email names the company, it is guessed from the sender's web domain, and an invitation sent through a hiring system or a free mail address is skipped. After "applying for", "considered for" or "candidate for" the position "with", the name is read as the company, even if it is a person's.
- In "your application for X at Y", the company is missed when the title holds a word such as "about" or "you". The word "with" does not hide the company.
- Job titles and company names are cut at " (", `?`, `;` and `:`. Company names are also cut at " - " and `|`. Long names are shortened.
- A job title keeps " - " and `|`, so "Engineer - Payments" arrives whole. A location, or a person's name, written after one of them is sent with the title.
- Job titles keep plain numbers such as "4K" or "25k-30k", even when they are pay. Pay is cut from a title only at a currency sign or code, a comma-grouped number, or wording such as "per month". Company names are also cut at large plain numbers.
- A company whose name starts like a job board or hiring system is skipped, for example "Greenhouse Studio" or "Seek Capital". The words are JobStreet, SEEK, LinkedIn, Indeed, Kalibrr, Workable, Greenhouse, Lever, Workday, MyWorkday and SmartRecruiters.
- In a plain text email from an employer, a name that wraps onto the next line is cut there: "Examplia" at the end of one line and "Labs Philippines" on the next arrives as "Examplia". A job title that wraps can be missed, so a rejection says "Role not stated" and a confirmation is ignored.
- A company name written all in lowercase can be missed.
- When the email does not name the company, it is guessed from the sender's web domain and marked for review. The guess can be wrong, for example a testing service that sends an exam for an employer.

**Which emails are read**

- A rejection whose subject has none of the searched words is never read, unless it comes from one of the job site senders listed above.
- Some sentences that start with a condition ("If", "Should", "Unless", "In case", and "When" or "Once" about the future) are ignored on purpose. So is wording that follows "if", "unless" or "in case" later in a sentence, such as "we will let you know if your application was not successful".
- A condition that comes after the wording is not noticed: "we would like to invite you to an interview if your profile matches" is read as an invitation.
- Rejection or invitation wording the rules do not know, such as "you have not been shortlisted" or "we would like to schedule an interview", arrives as a confirmation marked "(check)" or not at all.
- Mail about a credit card, loan, mortgage, visa, scholarship, admission, insurance or passport application is ignored unless it also has a job word such as "position", "role" or "candidate". This includes a job email that only mentions "a visa application" in passing; the plural, as in "we do not sponsor visa applications", is fine. Other applications that are not for a job, such as a grant, can still arrive marked "(check)".
- In a reply, the quoted earlier email is not read, and a subject that starts with "Re:" does not count as news. A title that is only in the quoted part arrives as "Role not stated".
- If an email has both a plain and a formatted version, only the plain one decides whether it is job mail. If the plain one is just a placeholder such as "view this in an HTML client", the email is skipped without a message.
- An application confirmation with no job title is ignored.
- The job site rules were each written from one example email. If a site words or lays out its email differently, the email can be missed without any message.

**Job links**

- Emails that have only a formatted (HTML) version usually give no job link. Indeed and Kalibrr suggestions never have one.
- A link is sent only when it is a LinkedIn or JobStreet job page whose address is the site, `jobs/view` or `job`, and the job's number. Every other link is left out, including company careers pages, because an address can hold a personal code. Anything after `?` or `#` is removed.
- No link is sent when an email links to more than one job outside a list such as "similar jobs", because the right one is not certain. The same happens when it also links to a careers page, or writes one JobStreet job in two forms, such as with and without a `/` at the end.
- A job link that comes after wording such as "other roles" or "other positions" is not sent, even when that wording is an ordinary sentence and not the start of a list.
- If a LinkedIn rejection has no link of its own, and its only "View job" link is a suggested job without such a heading, that wrong link can still be sent.
- LinkedIn links are always sent in the form `https://www.linkedin.com/jobs/view/<number>/`. An application you saved yourself with another form of the link is matched by company and title instead.

**Missed mail**

- An email that cannot be read can be lost: once the script moves past it, it does not come back.
- A full Talaan inbox pauses a long first read, so newer mail waits until you clear the inbox.
- During the first read, if the run that reaches the end could not read an email (and did not stop for too many unreadable messages), the script starts the 30 days again next hour, until it can read the email or the email is older than 30 days.
- Partway through a long read, the script stays at that point if none of the emails left to a run can be read (for example, the only one remaining), or if it tries at least 8 and more than a quarter keep failing. Newer mail then waits until those emails are too old to be searched: up to about 60 days, or until they are 30 days old during the first read.
- One email that meets a server error in a run is skipped, and the run can still finish. Later runs try it again while it is in the days they search, usually the last 3. After that it is lost; the log line gives its ID.
- If two emails meet a server error on every run, the script cannot read past the second one until one of them is too old to be searched: 30 days old during the first read, otherwise up to about 60. Older mail it had not read yet drops out of the search first, so it is never read. Partway through a long read, newer mail waits too. Google does not send a failure email for this. The same applies to a single email that is refused for rate limiting on every run.
- If the script is off for more than 60 days, older mail is not read.

**Failure emails**

- While your token is expired, Google sends a failure email for each run that has something to send, up to one an hour, until you replace the token or delete the trigger.

## Report an email it got wrong

Open an issue on this repository with the sender's domain, the subject and the few lines that name the company, title and decision. Issues are public: replace every name, company, address, number and link with made-up ones first.
