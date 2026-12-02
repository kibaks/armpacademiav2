# Liaison WhatsApp — Academia

État au 2 décembre 2026 : raccordement applicatif préparé ; activation Meta à autoriser et vérifier.

## Ressources identifiées dans Meta

- Application : academia itech, 1386267503708967 (non publiée lors de la vérification).
- Portefeuille : ARMP RDC Officiel, 1752645762300128.
- Compte WhatsApp choisi par le propriétaire : doccheck, 904569302375738.
- Numéro : +243 902 288 868 ; Phone Number ID : 1315098125015105.
- Le compte test de l’application est distinct : 1141398528268332. Ne pas utiliser son numéro pour le raccordement doccheck.

## Configuration serveur

Variables privées : WHATSAPP_ACCESS_TOKEN, WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN.
Variables de routage : WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_ACCOUNT_ID, WHATSAPP_BUSINESS_NUMBER (chiffres internationaux sans +), WHATSAPP_API_VERSION=v25.0.
WHATSAPP_ENABLED=true active le service seulement lorsque toutes les variables requises sont présentes.
Aucune de ces clés ne doit être préfixée VITE_, enregistrée dans Git ou partagée dans le chat.

Callback Meta : https://armpacademiav2.vercel.app/api/whatsapp/webhook.
Le GET vérifie le challenge ; le POST exige X-Hub-Signature-256 sur le corps brut.
Seuls les messages du compte et du numéro configurés sont acceptés. L’abonnement Meta doit inclure messages. La publication de l’app et les exigences d’accès Meta doivent être vérifiées avant les tests de production.

## Liaison d’un apprenant

Profil → WhatsApp & Alertes → Lier mon WhatsApp. L’utilisateur ouvre le lien et envoie personnellement le message LIER avec un code aléatoire à usage unique, valable dix minutes. Le webhook signé établit alors la liaison. Un numéro ne peut pas être lié à deux comptes. Le drapeau historique whatsappLinked du profil ne constitue pas une preuve de liaison.

Les messages d’utilisateurs non liés sont ignorés afin de préserver les autres usages de doccheck. Les questions des utilisateurs liés sont traitées en arrière-plan avec le moteur Qwen existant. La tutrice est limitée à la formation en commande publique et ne modifie ni droits, ni résultats, ni niveaux.

Les réponses libres respectent la fenêtre de 24 heures. Les notifications initiées par l’administrateur nécessitent le consentement et WHATSAPP_NOTIFICATION_TEMPLATE : un modèle utilitaire approuvé par Meta, avec un paramètre texte de corps {{1}}. Langue : WHATSAPP_TEMPLATE_LANGUAGE=fr, à adapter au modèle réellement approuvé. Les tarifs applicables sont ceux du compte Meta.

Espace administrateur → Système → Notification WhatsApp : choisir un compte, saisir un message, confirmer l’envoi. L’API refuse un destinataire non lié ou sans consentement. STOP désactive les notifications. L’utilisateur peut dissocier sa liaison depuis son profil.

## Persistance et livraison

Les liaisons, codes et événements utilisent les espaces privés whatsappLinks, whatsappCodes, whatsappEvents dans la source d’authentification PostgreSQL lorsqu’elle est configurée. Ils ne sont pas exposés aux clients Firestore.

La réception est persistée avant l’accusé de réception. waitUntil maintient le traitement dans la limite de durée de la fonction Vercel ; ce mécanisme ne constitue pas une file durable avec reprise automatique après interruption. Les événements failed restent enregistrés et nécessitent une nouvelle question ou une reprise opérateur. Les événements sending/delivery_unknown ne sont pas renvoyés automatiquement pour limiter les doublons après un résultat réseau incertain. Les accusés de livraison Meta ne sont pas encore intégrés à l’interface ; une acceptation par l’API ne prouve pas une réception par le destinataire.

Les envois de test doivent être explicitement approuvés avec leur destinataire. Aucun jeton Meta n’a été créé ni aucun message réel envoyé pendant les tests locaux.

Sources : https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started/ ; https://developers.facebook.com/docs/graph-api/webhooks/getting-started/ ; https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package#waituntil
