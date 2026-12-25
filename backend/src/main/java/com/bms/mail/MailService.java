package com.bms.mail;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.MessageSource;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.Locale;

/**
 * Sends account emails when an SMTP server is configured (SMTP_HOST). Without one, isEnabled() is false and the
 * features that need email say so instead of pretending to send.
 */
@Service
public class MailService {
    private static final Logger log = LoggerFactory.getLogger(MailService.class);

    private final JavaMailSender sender;
    private final MessageSource messages;
    private final boolean enabled;
    private final String from;
    private final String appUrl;

    public MailService(JavaMailSender sender, MessageSource messages, @Value("${spring.mail.host:}") String host,
                       @Value("${app.mail.from}") String from, @Value("${app.public-url}") String appUrl) {
        this.sender = sender;
        this.messages = messages;
        this.enabled = !host.isBlank();
        this.from = from;
        this.appUrl = appUrl.replaceAll("/+$", "");
    }

    public boolean isEnabled() {
        return enabled;
    }

    /** Sends mail.&lt;kind&gt;.subject and .body with a link, in the reader's language, once the transaction commits. */
    public void sendLink(String kind, String to, String name, String language, String path) {
        Locale locale = Locale.forLanguageTag(language == null ? "en" : language);
        SimpleMailMessage mail = new SimpleMailMessage();
        mail.setFrom(from);
        mail.setTo(to);
        mail.setSubject(messages.getMessage("mail." + kind + ".subject", null, locale));
        mail.setText(messages.getMessage("mail." + kind + ".body", new Object[]{name, appUrl + path}, locale));
        // On its own thread, so the response time does not show whether an account exists.
        Runnable send = () -> Thread.startVirtualThread(() -> {
            try {
                sender.send(mail);
            } catch (Exception e) {
                log.error("Could not send the {} email", kind, e);
            }
        });
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            send.run();
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                send.run();
            }
        });
    }
}
