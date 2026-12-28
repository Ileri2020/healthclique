// export const serveraddr = "http://localhost:8000"
export const serveraddr = "https://servesucco.onrender.com"

export const name = "HealthClique Limited"
export const companyName = "HealthClique Limited"
export const supermarketName = "HealthClique Supermarket"
export const formerBusinessName = "Health Clique"
export const preferredSocialHandle = "@healthclique"
export const pharmacyTagline = "Your health on click always"
export const useLogo2 = true
export const enableAnimatedBackgrounds = false
export const appNameUpper = name.toUpperCase()
export const appNameLower = name.toLowerCase()
export const appSlug = appNameLower.replace(/[^a-z0-9]+/g, "")
export const appKebab = name
  .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-|-$/g, "")

export const appDomain = "healthcliquecare.com"
export const appOrigin = `https://${appDomain}`
export const appUrl = `${appOrigin}/`
export const appDisplayDomain = `www.${appDomain}`
export const appLogo2Url = "/logo2.png"
export const appLogoUrl = useLogo2 ? appLogo2Url : "/app-logo.webp"
export const appLogoLayers = {
  circle: "/logo-circle.webp",
  drug: "/logo-drug.webp",
  lightCircle: "/logo-circle-light.webp",
  lightDrug: "/logo-drug-light.webp",
} as const
export const appSymbolLogoUrl = "/futuremed-pharmacy-symbol.svg"
export const localUrl = "http://localhost:3000"
export const localHttpsUrl = "https://localhost:3000"
export const localHostnames = ["localhost", "127.0.0.1", "::1", "[::1]"]

export const supportEmail = "healthcliquespecialties@gmail.com"
export const pharmacyNeighborhood = "Alapere"
export const pharmacyAddress = "22 Akinagbe, Alapere, Ketu, Lagos State"
export const pharmacyMapUrl = `https://maps.google.com/?q=${encodeURIComponent(pharmacyAddress)}`
export const pharmacyMapEmbedUrl = `https://www.google.com/maps?q=${encodeURIComponent(pharmacyAddress)}&output=embed`
export const productPriceMarkup = 1.3
export const deliveryPricePerKm = 70
export const pharmacyPhoneNumbers = [
  { display: "(+234) 816 968 4400", tel: "+2348169684400", whatsapp: "2348169684400" },
] as const
export const pharmacyWhatsappNumber = pharmacyPhoneNumbers[0].whatsapp
export const pharmacyOpeningHours = [
  { days: "Monday to Saturday", hours: "8am to 10pm" },
  { days: "Sunday", hours: "2pm to 9pm" },
] as const
export const facebookUrl = "https://www.facebook.com/"
export const instagramUrl = "https://www.instagram.com/healthclique_specialties?utm_source=qr"
export const socials = [
  { icon: "linkedin", path: "https://www.linkedin.com/" },
  { icon: "facebook", path: facebookUrl },
  { icon: "whatsapp", path: `https://wa.me/${pharmacyWhatsappNumber}` },
  { icon: "instagram", path: instagramUrl },
  { icon: "email", path: `mailto:${supportEmail}` },
] as const

export const SEO_CONFIG = {
  description: "Your one stop shop for health needs",
  fullName: name,
  name,
  slogan: pharmacyTagline,
}

export const SYSTEM_CONFIG = {
  redirectAfterSignIn: "/dashboard/uploads",
  redirectAfterSignUp: "/dashboard/uploads",
}
