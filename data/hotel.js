// All hotel details live here. Leave a value as "" until you have the real one:
// the website shows a clearly marked gap for it.
module.exports = {
    name: "Hotel A.K. International",
    // Address, map and timings come from public listings (yappe.in, trip.com).
    // Confirm them with the hotel before the website goes live
    // The phone number is used for calls, and enquiries are sent to it on WhatsApp
    phone: "+91 72099 57457",
    email: "",
    address: "Matwari, near Gandhi Maidan, Hazaribagh, Jharkhand 825301",
    mapUrl: "https://www.google.com/maps/dir/?api=1&destination=23.9951993%2C85.3780754", // Google Maps link
    gettingHere: "", // for example "2 km from the railway station"
    checkIn: "12:30 PM", // for example "2 PM"
    checkOut: "11:30 AM",
    idToBring: "", // which ID guests must show at check-in
    waysToPay: "", // for example "Cash, card and UPI"
    cancellation: "", // your rule, in one or two sentences
    tagline: "For work trips, family holidays and weddings.",
    // "Good to know" questions on the home page. Check-in, ID, payment and cancellation
    // questions are added on their own once those values above are filled in
    faq: [
        {
            id: "stay", name: "Your stay",
            questions: [
                ["Can I arrive late at night?", "Yes. Reception is open 24 hours, so late arrivals and early departures are fine."],
                ["Which room types do you have?", "Five: Standard, Deluxe, Super Deluxe, Super Deluxe Family and Suite."],
                ["Are the rooms air-conditioned?", "Yes."],
                ["Is Wi-Fi free?", "Yes, Wi-Fi is free during your stay."],
                ["Is there a lift?", "Yes, which helps elderly guests and anyone with heavy luggage."],
                ["What happens in a power cut?", "The hotel has backup power."],
            ],
        },
        {
            id: "food", name: "Food",
            questions: [
                ["Is there a restaurant at the hotel?", "Yes, there is an indoor dining room within the hotel."],
                ["Is breakfast served?", "Yes, breakfast is served at the hotel."],
                ["Can I eat in my room?", "Yes, room service brings meals and refreshments to your door."],
            ],
        },
        {
            id: "events", name: "Weddings and meetings",
            questions: [
                ["Do you host weddings and parties?", "Yes, in our celebration hall. Guest rooms are in the same building."],
                ["Can the hotel arrange the food?", "Yes, we offer catering for weddings, parties and functions."],
                ["Is there a room for meetings?", "Yes, a conference room with a U-shaped table."],
            ],
        },
        {
            id: "travel", name: "Parking and travel",
            questions: [
                ["Is there parking?", "Yes, there is parking for our guests at the hotel."],
                ["Can you help with a taxi?", "Yes, our travel desk helps with taxis and local travel."],
                ["Can I leave my bags after check-out?", "Yes. Collect them when you are ready to go."],
            ],
        },
    ],
    // One entry per paragraph
    about: [
        "Hotel A.K. International is a place to stay for work, for family time and for celebrations. You can eat at the hotel, park here and use Wi-Fi during your stay. Reception is open 24 hours, so there is always someone to help.",
        "Planning a wedding, a party or a meeting? Our event space and our rooms are in one place, so your guests can stay where you celebrate.",
    ],

    // The room chooser on the home page
    rooms: {
        intro: "Five room categories, from Standard to Suite. Choose the one that suits your stay, and we will confirm its details when you enquire.",
        // One entry per room category. "photo" is the filename (without .jpg) in public/images.
        // Fill in guests, size and amenities once confirmed; until then they show "To be confirmed".
        // Prices are not here: they are set on the Rooms page of the admin panel
        options: [
            { id: "suite", name: "Suite Room", photo: "room-suite", guests: "", size: "", amenities: "", text: "Our suite category. Ask us about its layout and whether it suits your stay." },
            { id: "family", name: "Super Deluxe Family Room", photo: "room-family", guests: "", size: "", amenities: "", text: "Travelling together? Tell us how many adults and children are coming." },
            { id: "super-deluxe", name: "Super Deluxe Room", photo: "room-super-deluxe", more: ["room-super-deluxe-2", "room-super-deluxe-3"], guests: "", size: "", amenities: "", text: "Ask us how it differs from the Deluxe Room before you choose." },
            { id: "deluxe", name: "Deluxe Room", photo: "2-bed", caption: "One of our rooms", guests: "", size: "", amenities: "", text: "Send us your dates and we will confirm what this room includes." },
            { id: "standard", name: "Standard Room", photo: "room-standard", guests: "", size: "", amenities: "", text: "For a straightforward stay. Ask us about availability on your dates." },
        ],
        // Shown below the chooser. These are for the hotel as a whole, not promised for every room
        common: ["Air conditioning", "Wi-Fi", "Television", "Telephone", "Tea and coffee (in some rooms)", "Reception service", "Wake-up call", "Restaurant", "Car parking", "Electricity backup"],
    },

    // The tabs on the Facilities page. Each facility below names its tab
    facilityTabs: [
        { id: "room", name: "In your room" },
        { id: "dining", name: "Dining" },
        { id: "events", name: "Events and meetings" },
        { id: "services", name: "Guest services" },
        { id: "travel", name: "Travel and parking" },
        { id: "comfort", name: "Comfort and wellness" },
    ],

    // Add, remove or rename entries freely. "photo" is the filename (without .jpg) in public/images.
    // "description" is the opening line and "points" are the bullet points on the Facilities page.
    // A facility without a photo is shown as a card below the others. "icon" picks the drawing on the card
    // (the choices are in views/partials/facility-icon.ejs)
    // "confirm: true" shows a "To be confirmed" tag. Delete it once the hotel says yes, or delete the whole entry
    facilities: [
        {
            tab: "dining", photo: "cafe", name: "Dining", description: "Unhurried meals in a comfortable setting, without stepping out of the hotel.",
            alt: "Dining room with set tables",
            points: ["An indoor dining room within the hotel", "Comfortable, cushioned seating", "Tables arranged for couples, families and small groups"],
        },
        {
            tab: "events", photo: "conference-room", name: "Conference room", description: "A composed, focused setting for the meetings that matter.",
            alt: "Conference room with a U-shaped table",
            points: ["U-shaped table, giving everyone a clear view of each other", "Cushioned chairs on wheels that move with ease", "Well suited to meetings and training sessions"],
        },
        {
            tab: "services", photo: "reception", name: "24-hour reception", description: "A warm welcome at any hour, whether you arrive late at night or leave at dawn.",
            alt: "Reception desk",
            points: ["Open day and night", "Assistance for late arrivals and early departures", "One desk for your requests throughout the stay"],
        },
        {
            // "heading" is shown instead of the name, "enquire" adds the "Talk to the hotel" button
            tab: "events", photo: "celebration-hall", name: "Event space", heading: "Weddings and events", enquire: true,
            description: "Life's milestones deserve a gracious setting and thoughtful planning.",
            alt: "Celebration hall with sofas, chairs and tall windows",
            points: ["A celebration hall for weddings, parties and family functions", "Sofa and chair seating, with tall windows for natural daylight", "Guest rooms in the same building, so your guests stay close", "Share your date and guest count, and we will help you plan"],
        },
        {
            tab: "travel", photo: "", name: "Guest parking", icon: "parking", description: "Arrive with ease.",
            points: ["Parking for our guests at the hotel", "Convenient for families and road travellers"],
        },
        {
            tab: "services", photo: "", name: "Free Wi-Fi", icon: "wifi", description: "Stay connected, at your own pace.",
            points: ["Free Wi-Fi during your stay", "Keep up with work, family and travel plans"],
        },
        {
            tab: "dining", photo: "", name: "Room service", icon: "cloche", description: "Dine in the privacy of your room.",
            points: ["Meals and refreshments brought to your door", "A quiet choice after a long journey or a late meeting"],
        },
        {
            tab: "services", photo: "", name: "Housekeeping", icon: "bed", description: "A fresh, well-kept room, day after day.",
            points: ["Regular cleaning of your room", "Fresh linen and towels"],
        },
        {
            tab: "services", photo: "", name: "Laundry and ironing", icon: "laundry", description: "Step out looking your best.",
            points: ["Washing and ironing for your clothes", "Handy for business trips and wedding stays"],
        },
        {
            tab: "travel", photo: "", name: "Travel desk", icon: "pin", description: "Plan your outings with ease.",
            points: ["Help with taxis and local travel", "Suggestions for places to visit nearby"],
        },
        {
            tab: "travel", photo: "", name: "Luggage storage", icon: "luggage", description: "Travel light between check-out and departure.",
            points: ["Leave your bags before check-in or after check-out", "Collect them when you are ready to go"],
        },
        {
            tab: "dining", photo: "", name: "Breakfast", icon: "sunrise", description: "Begin your morning gently.",
            points: ["Breakfast served at the hotel", "An easy start before meetings or sightseeing"],
        },
        {
            tab: "events", photo: "", name: "Event catering", icon: "cutlery", description: "Good food, at the heart of every celebration.",
            points: ["Catering by the hotel for weddings, parties and functions", "Share your guest count and food preferences with us"],
        },
        {
            tab: "room", photo: "", name: "Air-conditioned rooms", icon: "snow", description: "Cool comfort, whatever the season.",
            points: ["Air conditioning in the rooms", "Rest well after a day out"],
        },
        {
            tab: "comfort", photo: "", name: "Lift", icon: "lift", description: "Effortless movement between floors.",
            points: ["Lift access in the building", "Helpful for elderly guests and heavy luggage"],
        },
        {
            tab: "comfort", photo: "", name: "Power backup", icon: "bolt", description: "Your stay, uninterrupted.",
            points: ["Backup power during electricity cuts"],
        },
        {
            tab: "comfort", photo: "", name: "CCTV and security", icon: "shield", description: "Peace of mind throughout your stay.",
            points: ["CCTV and security arrangements at the hotel"],
        },
        {
            tab: "comfort", photo: "", name: "Gym", icon: "dumbbell", description: "Keep your routine while you travel.",
            points: ["A gym at the hotel for staying guests"],
        },
        {
            tab: "room", photo: "", name: "Television", icon: "tv", description: "Unwind at the end of the day.",
            points: ["A television in your room", "Catch the news or relax in the evening"],
        },
        {
            tab: "room", photo: "", name: "Tea and coffee", icon: "cup", description: "A warm cup, whenever you like.",
            points: ["Tea and coffee-making facilities in your room"],
        },
        {
            tab: "room", photo: "", name: "In-room telephone", icon: "phone", description: "Help is only a call away.",
            points: ["A telephone in your room", "Reach reception without stepping out"],
        },
        {
            tab: "services", photo: "", name: "Wake-up call", icon: "clock", description: "Never miss an early start.",
            points: ["Ask reception for a wake-up call", "Handy for early trains, flights and meetings"],
        },
    ],
    // "caption" says what the photo shows. It is also read aloud to blind visitors.
    // "category" makes the filter buttons on the Gallery page: a new name here adds a new button
    // With a database, the Gallery page is managed in the admin panel and this list is only the fallback
    gallery: [
        { photo: "gallery-hotel", caption: "The hotel", category: "Hotel" },
        { photo: "reception", caption: "Reception", category: "Hotel" },
        { photo: "celebration-hall", caption: "Lounge", category: "Hotel" },
        { photo: "room-suite", caption: "Suite", category: "Rooms" },
        { photo: "2-bed", caption: "Room with two beds", category: "Rooms" },
        { photo: "1-bed", caption: "Room with a double bed", category: "Rooms" },
        { photo: "cafe", caption: "Restaurant", category: "Dining" },
        { photo: "cafe2", caption: "Dining room", category: "Dining" },
        { photo: "jhumar", caption: "Chandelier", category: "Dining" },
        { photo: "conference-room", caption: "Conference room", category: "Meetings" },
    ],
};
