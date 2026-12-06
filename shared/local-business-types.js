const TYPES =
  `localbusiness animalshelter archiveorganization automotivebusiness autobodyshop autodealer autopartsstore autorental autorepair autowash gasstation motorcycledealer motorcyclerepair childcare dentist drycleaningorlaundry emergencyservice firestation hospital policestation employmentagency entertainmentbusiness adultentertainment amusementpark artgallery casino comedyclub movietheater nightclub financialservice accountingservice automatedteller bankorcreditunion insuranceagency foodestablishment bakery barorpub brewery cafeorcoffeeshop distillery fastfoodrestaurant icecreamshop restaurant winery governmentoffice postoffice healthandbeautybusiness beautysalon dayspa hairsalon healthclub nailsalon tattooparlor homeandconstructionbusiness electrician generalcontractor hvacbusiness housepainter locksmith movingcompany plumber roofingcontractor internetcafe legalservice attorney notary library lodgingbusiness bedandbreakfast campground hostel hotel motel resort vacationrental medicalbusiness medicalclinic optician pharmacy physician physiotherapy professionalservice radiostation realestateagent recyclingcenter selfstorage shoppingcenter sportsactivitylocation bowlingalley exercisegym golfcourse publicswimmingpool skiresort sportsclub stadiumorarena tenniscomplex store florist pawnshop tireshop televisionstation touristinformationcenter travelagency cleaningservice pestcontrol`.split(
    " "
  );

export const LOCAL_BUSINESS_TYPES = new Set(TYPES);

export const isLocalBusinessType = (type = "") => {
  const key = String(type).toLowerCase();
  return LOCAL_BUSINESS_TYPES.has(key) || key.endsWith("store");
};
