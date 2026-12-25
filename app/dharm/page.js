import './dharm-home.css';
import DharmHome from '@/components/dharm/DharmHome.jsx';

export default function DharmPage() {
  return (
    <DharmHome
      brandName="Dharm AI"
      tagline="ज्ञान, समाधान और सहयोग — हमेशा आपके साथ..."
      creatorName="Dharmraj Jat"
      userInitial="D"
      notificationCount={3}
      timeZone="Asia/Kolkata"
    />
  );
}
