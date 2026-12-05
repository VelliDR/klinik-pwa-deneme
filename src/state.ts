import type { AppState } from './types/clinical';

export const appState: AppState = {
    // 1. Global Biometry (Ortak)
    biometry: {
        ageYears: null,
        ageMonths: null,
        ageWeeks: null,
        ageDays: null,
        ageHours: null,
        dob: null,
        birthTime: null,
        ageFormatted: null,
        ageGroupTag: null,
        isNeonate: false,
        birthWeightG: null,
        gender: null, // 'M' or 'F'
        weightKg: null,
        heightCm: null,
        bsa: null,
        bmi: null,
        ibwKg: null,
        adjBwKg: null,
        isObese: false,
        egfr: null,
        egfrAbsolute: null,
        egfrFormula: null,
        cystatinC: null,
        heartRate: null
    },

    // 2. Sekme-Spesifik Veriler
    pediatrics: {
        active: false,
        percentiles: null,
        targetHeight: null,
        correctedAge: null,
        bp: null,
        centor: null,
        vaccines: null,
        syrupDose: null,
        pews: null,
        pgcs: null,
        iron: null,
        growthVelocity: null,
        cranialScreening: null
    },
    
    surgery: {
        active: false,
        alvarado: null,
        air: null,
        aas: null,
        appendicitisTriad: null,
        tokyoCholecystitis: null,
        parklandCholecystitis: null,
        strasbergBismuth: null,
        ranson: null,
        atlantaMarshall: null,
        bisap: null,
        mctsi: null,
        diverticulitis: null,
        groinHernia: null,
        ventralHernia: null,
        hemorrhoid: null,
        perianalFistula: null,
        colorectalTnm: null,
        malignantPolyp: null,
        solidOrganTrauma: null,
        clavienDindoCci: null,
        asaPs: null,
        parkland: null,
        suture: null
    },

    obgyn: {
        active: false,
        trimester: null,
        eddData: null,
        bishop: null,
        preeclampsia: null
    },

    medicine: {
        active: false,
        pregnancyTrimester: null,
        bloodGas: null,
        fluid: null,
        neonatalFluid: null,
        sodium: null,
        calcium: null,
        infusion: null,
        gir: null,
        steroid: null,
        homaIR: null,
        news2: null,
        gcs: null,
        childPugh: null,
        meld3: null,
        nihss: null,
        abcd2: null,
        sofa: null,
        qsofa: null,
        gbs: null
    },

    other: {
        active: false,
        cardiac: null,
        axis: null,
        drugPrescription: null
    },

    // 3. İleri Düzey Klinik Motorlar
    thrombosis: {
        active: false,
        wellsDVT: null,
        wellsPTE: null,
        perc: null,
        cha2ds2vasc: null,
        hasbled: null,
        heart: null
    },

    nephroTox: {
        active: false,
        fena: null,
        feurea: null,
        correctedSodium: null,
        osmolalGap: null,
        paracetamol: null,
        curb65: null
    },

    neonatology: {
        active: false,
        bhutani: null,
        apgar: null,
        westleyCroup: null,
        cdsDehydration: null,
        weightLoss: null
    },

    safetyPrescription: {
        active: false,
        interactions: null,
        renalAdjustments: null,
        tripleWhammy: null,
        pregnancySafety: null,
        neonatalDrugSafety: null,
        serotoninSyndrome: null,
        hyperkalemiaRisk: null,
        cypStatinInteraction: null,
        hepaticSafety: null,
        selectedSafetyDrugs: [],
        selectedSupplements: [],
        supplementSafety: null,
        recentDiscontinuedDrugs: [],
        admissionUnit: 'OUTPATIENT',
        pgxProfile: {
            cyp2d6: 'UNKNOWN_NM',
            cyp2c19: 'UNKNOWN_NM'
        },
        clinicalMonitoringOrders: [],
        overrideAuditLog: []
    },

    treatment: {
        active: false,
        selectedDrugs: []
    },

    emergency: {
        active: false,
        anaphylaxis: null,
        statusEpilepticus: null
    }
};

