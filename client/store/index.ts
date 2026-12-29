import { configureStore } from "@reduxjs/toolkit";
import athleteAuthReducer from "./slices/athleteAuthSlice";
import staffAuthReducer from "./slices/staffAuthSlice";
import athletePortalReducer from "./slices/athletePortalSlice";
import athleteTeamsReducer from "./slices/athleteTeamsSlice";
import gamificationReducer from "./slices/gamificationSlice";
import staffPortalReducer from "./slices/staffPortalSlice";
import marketplaceReducer from "./slices/marketplaceSlice";
import registrationCheckoutReducer from "./slices/registrationCheckoutSlice";
import groupRegistrationReducer from "./slices/groupRegistrationCheckoutSlice";
import paymentMethodsReducer from "./slices/paymentMethodsSlice";
import appConfigReducer from "./slices/appConfigSlice";
import publicHomeReducer from "./slices/publicHomeSlice";
import publicTeamsReducer from "./slices/publicTeamsSlice";
import blogsReducer from "./slices/blogsSlice";
import geoReducer from "./slices/geoSlice";
import organizerSignupReducer from "./slices/organizerSignupSlice";
import publicSiteReducer from "./slices/publicSiteSlice";
import feePlansReducer from "./slices/feePlansSlice";
import siteAdminReducer from "./slices/siteAdminSlice";
import simulationReducer from "./slices/simulationSlice";
import globalSearchReducer from "./slices/globalSearchSlice";
import eventTrackingReducer from "./slices/eventTrackingSlice";
import eventInsightsReducer from "./slices/eventInsightsSlice";
import oxxoVoucherReducer from "./slices/oxxoVoucherSlice";
import { trackingListener } from "./trackingListener";

export const store = configureStore({
  reducer: {
    athleteAuth: athleteAuthReducer,
    staffAuth: staffAuthReducer,
    athletePortal: athletePortalReducer,
    athleteTeams: athleteTeamsReducer,
    gamification: gamificationReducer,
    staffPortal: staffPortalReducer,
    marketplace: marketplaceReducer,
    registrationCheckout: registrationCheckoutReducer,
    groupRegistration: groupRegistrationReducer,
    paymentMethods: paymentMethodsReducer,
    appConfig: appConfigReducer,
    publicHome: publicHomeReducer,
    publicTeams: publicTeamsReducer,
    blogs: blogsReducer,
    geo: geoReducer,
    organizerSignup: organizerSignupReducer,
    publicSite: publicSiteReducer,
    feePlans: feePlansReducer,
    siteAdmin: siteAdminReducer,
    simulation: simulationReducer,
    globalSearch: globalSearchReducer,
    eventTracking: eventTrackingReducer,
    eventInsights: eventInsightsReducer,
    oxxoVoucher: oxxoVoucherReducer,
  },
  middleware: (getDefault) => getDefault().prepend(trackingListener.middleware),
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
export type AppStore = typeof store;
