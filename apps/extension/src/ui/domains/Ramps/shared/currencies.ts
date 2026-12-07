import aeFlag from "./flags/ae.svg?url"
import arFlag from "./flags/ar.svg?url"
import auFlag from "./flags/au.svg?url"
import azFlag from "./flags/az.svg?url"
import baFlag from "./flags/ba.svg?url"
import bfFlag from "./flags/bf.svg?url"
import bgFlag from "./flags/bg.svg?url"
import bmFlag from "./flags/bm.svg?url"
import boFlag from "./flags/bo.svg?url"
import brFlag from "./flags/br.svg?url"
import bwFlag from "./flags/bw.svg?url"
import caFlag from "./flags/ca.svg?url"
import chFlag from "./flags/ch.svg?url"
import clFlag from "./flags/cl.svg?url"
import coFlag from "./flags/co.svg?url"
import crFlag from "./flags/cr.svg?url"
import czFlag from "./flags/cz.svg?url"
import dkFlag from "./flags/dk.svg?url"
import doFlag from "./flags/do.svg?url"
import euFlag from "./flags/eu.svg?url"
import gaFlag from "./flags/ga.svg?url"
import gbFlag from "./flags/gb.svg?url"
import geFlag from "./flags/ge.svg?url"
import ghFlag from "./flags/gh.svg?url"
import gtFlag from "./flags/gt.svg?url"
import hkFlag from "./flags/hk.svg?url"
import hnFlag from "./flags/hn.svg?url"
import hrFlag from "./flags/hr.svg?url"
import huFlag from "./flags/hu.svg?url"
import idFlag from "./flags/id.svg?url"
import ilFlag from "./flags/il.svg?url"
import inFlag from "./flags/in.svg?url"
import isFlag from "./flags/is.svg?url"
import jmFlag from "./flags/jm.svg?url"
import joFlag from "./flags/jo.svg?url"
import keFlag from "./flags/ke.svg?url"
import khFlag from "./flags/kh.svg?url"
import kwFlag from "./flags/kw.svg?url"
import kzFlag from "./flags/kz.svg?url"
import laFlag from "./flags/la.svg?url"
import lkFlag from "./flags/lk.svg?url"
import mdFlag from "./flags/md.svg?url"
import mgFlag from "./flags/mg.svg?url"
import mkFlag from "./flags/mk.svg?url"
import mnFlag from "./flags/mn.svg?url"
import mxFlag from "./flags/mx.svg?url"
import myFlag from "./flags/my.svg?url"
import mzFlag from "./flags/mz.svg?url"
import ngFlag from "./flags/ng.svg?url"
import noFlag from "./flags/no.svg?url"
import npFlag from "./flags/np.svg?url"
import nzFlag from "./flags/nz.svg?url"
import paFlag from "./flags/pa.svg?url"
import peFlag from "./flags/pe.svg?url"
import phFlag from "./flags/ph.svg?url"
import pkFlag from "./flags/pk.svg?url"
import plFlag from "./flags/pl.svg?url"
import pyFlag from "./flags/py.svg?url"
import roFlag from "./flags/ro.svg?url"
import rsFlag from "./flags/rs.svg?url"
import seFlag from "./flags/se.svg?url"
import sgFlag from "./flags/sg.svg?url"
import thFlag from "./flags/th.svg?url"
import tjFlag from "./flags/tj.svg?url"
import trFlag from "./flags/tr.svg?url"
import twFlag from "./flags/tw.svg?url"
import uaFlag from "./flags/ua.svg?url"
import ugFlag from "./flags/ug.svg?url"
import usFlag from "./flags/us.svg?url"
import uyFlag from "./flags/uy.svg?url"
import uzFlag from "./flags/uz.svg?url"
import yeFlag from "./flags/ye.svg?url"
import zaFlag from "./flags/za.svg?url"
import zmFlag from "./flags/zm.svg?url"
import zwFlag from "./flags/zw.svg?url"

type RampsCurrencies = {
  [key: string]: {
    name: string
    icon: string
  }
}

const RAMPS_CURRENCIES_MAP: RampsCurrencies = {
  ISK: { name: "Icelandic Krona", icon: isFlag },
  GEL: { name: "Georgian Lari", icon: geFlag },
  GBP: { name: "British Pound Sterling", icon: gbFlag },
  BAM: {
    name: "Bosnia-Herzegovina Convertible Mark",
    icon: baFlag,
  },
  COP: { name: "Colombian Peso", icon: coFlag },
  BRL: { name: "Brazilian Real", icon: brFlag },
  RSD: { name: "Serbian Dinar", icon: rsFlag },
  HUF: { name: "Hungarian Forint", icon: huFlag },
  HNL: { name: "Honduran Lempira", icon: hnFlag },
  MYR: { name: "Malaysian Ringgit", icon: myFlag },
  EUR: { name: "Euro", icon: euFlag },
  CHF: { name: "Swiss Franc", icon: chFlag },
  TJS: { name: "Tajikistani Somoni", icon: tjFlag },
  BMD: { name: "Bermudian Dollar", icon: bmFlag },
  KZT: { name: "Kazakhstani Tenge", icon: kzFlag },
  USD: { name: "United States Dollar", icon: usFlag },
  DKK: { name: "Danish Krone", icon: dkFlag },
  PEN: { name: "Peruvian Sol", icon: peFlag },
  DOP: { name: "Dominican Peso", icon: doFlag },
  PYG: { name: "Paraguayan Guarani", icon: pyFlag },
  RON: { name: "Romanian Leu", icon: roFlag },
  BWP: { name: "Botswana Pula", icon: bwFlag },
  UAH: { name: "Ukrainian Hryvnia", icon: uaFlag },
  MZN: { name: "Mozambican Metical", icon: mzFlag },
  PLN: { name: "Polish Zloty", icon: plFlag },
  ILS: { name: "Israeli New Shekel", icon: ilFlag },
  LKR: { name: "Sri Lankan Rupee", icon: lkFlag },
  INR: { name: "Indian Rupee", icon: inFlag },
  KWD: { name: "Kuwaiti Dinar", icon: kwFlag },
  MXN: { name: "Mexican Peso", icon: mxFlag },
  THB: { name: "Thai Baht", icon: thFlag },
  NZD: { name: "New Zealand Dollar", icon: nzFlag },
  BGN: { name: "Bulgarian Lev", icon: bgFlag },
  KES: { name: "Kenyan Shilling", icon: keFlag },
  UYU: { name: "Uruguayan Peso", icon: uyFlag },
  NGN: { name: "Nigerian Naira", icon: ngFlag },
  LAK: { name: "Lao Kip", icon: laFlag },
  MKD: { name: "Macedonian Denar", icon: mkFlag },
  SEK: { name: "Swedish Krona", icon: seFlag },
  HKD: { name: "Hong Kong Dollar", icon: hkFlag },
  ZAR: { name: "South African Rand", icon: zaFlag },
  GTQ: { name: "Guatemalan Quetzal", icon: gtFlag },
  MDL: { name: "Moldovan Leu", icon: mdFlag },
  CRC: { name: "Costa Rican Colón", icon: crFlag },
  CZK: { name: "Czech Koruna", icon: czFlag },
  SGD: { name: "Singapore Dollar", icon: sgFlag },

  // Coinbase
  AED: { name: "United Arab Emirates Dirham", icon: aeFlag },
  ARS: { name: "Argentine Peso", icon: arFlag },
  AUD: { name: "Australian Dollar", icon: auFlag },
  AZN: { name: "Azerbaijani Manat", icon: azFlag },
  BOB: { name: "Bolivian Boliviano", icon: boFlag },
  CAD: { name: "Canadian Dollar", icon: caFlag },
  CLP: { name: "Chilean Peso", icon: clFlag },
  GHS: { name: "Ghanaian Cedi", icon: ghFlag },
  HRK: { name: "Croatian Kuna", icon: hrFlag },
  IDR: { name: "Indonesian Rupiah", icon: idFlag },
  JMD: { name: "Jamaican Dollar", icon: jmFlag },
  JOD: { name: "Jordanian Dinar", icon: joFlag },
  KHR: { name: "Cambodian Riel", icon: khFlag },
  MGA: { name: "Malagasy Ariary", icon: mgFlag },
  MNT: { name: "Mongolian Tugrik", icon: mnFlag },
  NOK: { name: "Norwegian Krone", icon: noFlag },
  NPR: { name: "Nepalese Rupee", icon: npFlag },
  PAB: { name: "Panamanian Balboa", icon: paFlag },
  PHP: { name: "Philippine Peso", icon: phFlag },
  PKR: { name: "Pakistani Rupee", icon: pkFlag },
  TRY: { name: "Turkish Lira", icon: trFlag },
  TWD: { name: "New Taiwan Dollar", icon: twFlag },
  UGX: { name: "Ugandan Shilling", icon: ugFlag },
  UZS: { name: "Uzbekistan Som", icon: uzFlag },
  XAF: { name: "Central African Cfa Franc", icon: gaFlag }, // used in multiple countries, use Gabon icon
  XOF: { name: "West African Cfa Franc", icon: bfFlag }, // used in multiple countries, use Burkina Faso icon
  YER: { name: "Yemeni Rial", icon: yeFlag },
  ZMW: { name: "Zambian Kwacha", icon: zmFlag },
  ZWL: { name: "Zimbabwean Dollar", icon: zwFlag },
}

export type RampsCurrency = RampsCurrencies[keyof RampsCurrencies] & { code: string }

export const RAMPS_CURRENCIES: RampsCurrency[] = Object.entries(RAMPS_CURRENCIES_MAP).map(
  ([code, data]) => ({ code, ...data })
)

export const getRampsCurrency = (code: string): RampsCurrency | null =>
  RAMPS_CURRENCIES_MAP[code] ? { code, ...RAMPS_CURRENCIES_MAP[code] } : null
