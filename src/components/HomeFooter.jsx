import { defaultHomeFooter, footerEmailLink, footerSocialLink } from '../data/home-footer.js';

export default function HomeFooter({ footer = defaultHomeFooter }) {
  const { ownerName, ownerTitle, email, facebookUrl, instagramUrl, deliveryPartner } = footer;
  const emailLink = footerEmailLink(email);
  const facebook = footerSocialLink(facebookUrl);
  const instagram = footerSocialLink(instagramUrl);

  return (
    <footer className="home-footer" id="home-footer" tabIndex={-1}>
      <div className="home-footer-column">
        {(ownerTitle || ownerName) && <p>{[ownerTitle, ownerName].filter(Boolean).join(': ')}</p>}
        {email && <p>Email: {emailLink ? <a href={emailLink}>{email}</a> : email}</p>}
      </div>
      <div className="home-footer-column">
        {(facebook || instagram) && <h2>Social Media</h2>}
        {facebook && <p><a href={facebook}>Facebook</a></p>}
        {instagram && <p><a href={instagram}>Instagram</a></p>}
      </div>
      <div className="home-footer-column">
        {deliveryPartner && <><h2>Delivery Partner</h2><p>{deliveryPartner}</p></>}
      </div>
    </footer>
  );
}
